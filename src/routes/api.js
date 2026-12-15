// =====================================================
// ROUTES / API — ghi, hoàn tác, lịch sử, thống kê
// =====================================================
const { SPREADSHEET_ID, NO_FILL_COLOR } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const {
  detectTables, isReadOnlySheet, buildRowValues, findRecentDuplicate, colLetter, amountTypeWarning
} = require('../tables');
const { pickTableForSubmit, pickWeekTable } = require('../table-options');
const { insertRowInTable } = require('../writer');
const { signUndo, verifyUndo, rowFingerprint, UNDO_TTL_MS } = require('../undo');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { vnNowMs, getTodayVN } = require('../time');
const {
  isValidMonth, currentMonthVN, shiftMonth, parseDateParts
} = require('../stats');
const { pickExpenseScope, summarizeMonthScope } = require('../stats-scope');
const { buildInsights } = require('../insights');
const { isAiEnabled } = require('../ai-advice');
const { goalsForMonth } = require('../goals-store');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin, canEditGoals } = require('../auth');
const {
  resolveSheetId, monthMismatchResponse, parseMonthTab, monthKeyOfTitle, entryDateParts
} = require('../month-tab');
const { findVisibleSheet } = require('../sheet-meta');
const { apiErrorBody } = require('../http-error');

// Giới hạn ghi: 20 lần/phút/người (in-memory, best-effort theo từng instance)
const SUBMIT_RATE_LIMIT = 20;
const SUBMIT_RATE_WINDOW_MS = 60 * 1000;
const submitLimiter = createLimiter({
  limit: SUBMIT_RATE_LIMIT,
  windowMs: SUBMIT_RATE_WINDOW_MS
});

module.exports = function register(app) {
app.post('/api/submit-expense', requireLogin,
  rateLimit(submitLimiter,
    req => (req.user && req.user.email) || 'unknown',
    `Bạn ghi quá nhanh (tối đa ${SUBMIT_RATE_LIMIT} lần/phút). Chờ chút rồi thử lại.`),
  async (req, res) => {
  try {
    const t0 = Date.now(), timings = {};
    // payer: parser tách "anh/em trả" → app ghi thẳng vào cột checkbox "Ai Chi"
    const { date, category, amount, payer, note, sheetId, tableKey, type,
      tableManual } = req.body;
    const amountNum = Number(amount) || 0;

    if (!amountNum && !category && !note) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    timings.meta = Date.now() - t0;
    const gid = resolveSheetId(sheetId, meta);
    const current = findVisibleSheet(meta, gid);
    if (!current) {
      return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
    }

    // Tab hệ thống / tổng hợp / biểu mẫu là chỉ đọc → không ghi chi tiêu
    if (isReadOnlySheet(current.title)) {
      return res.status(400).json({ error: 'Tab này chỉ đọc, không ghi chi tiêu vào được.' });
    }

    // Chống ghi nhầm tháng: tab "THÁNG 12-2026" mà ngày ghi là 1/1/2027.
    // Người dùng có thể xác nhận để ghi (forceMonth) — vd ghi bù khoản tháng cũ.
    if (req.body.forceMonth !== true) {
      const mismatch = monthMismatchResponse(current.title, date ? String(date) : getTodayVN());
      if (mismatch) return res.status(409).json(mismatch);
    }

    // Đọc tươi cho bước chống trùng: cache 10s có thể bỏ sót khoản vừa ghi
    // ở instance khác trên Vercel.
    const tRead = Date.now();
    const rows = await readAllValues(sheets, current.title, { fresh: true });
    timings.read = Date.now() - tRead;
    const tables = detectTables(rows, current.tables || []);
    if (tables.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bảng nào trong sheet này' });
    }
    // type do client gửi lên: income / expense. Chọn đúng loại bảng và chặn ghi nhầm.
    const picked = pickTableForSubmit(tables, tableKey, type);
    if (picked.error) return res.status(400).json({ error: picked.error });
    let table = picked.table;

    // Đang ở bảng tuần → tự chuyển sang đúng tuần của ngày ghi (khớp Sheet).
    // tableManual=true: khách đã tự chọn bảng/tuần trên app → ghi đúng bảng đó,
    // KHÔNG tự nhảy tuần (tránh "chọn Tuần 04 mà vào Tuần 03").
    const tabParts = parseMonthTab(current.title);
    const focused = tableManual === true
      ? { table, adjusted: null }
      : pickWeekTable(tables, table,
        entryDateParts(date, tabParts && tabParts.year), tabParts);
    table = focused.table;
    const weekAdjusted = focused.adjusted;
    // Chống ghi trùng: cùng nội dung + số tiền vừa được ghi trong 2 phút
    // (trường hợp mạng lỗi, người dùng bấm ghi lại lần nữa).
    // force=true: người dùng đã xác nhận muốn ghi thêm (2 khoản giống nhau thật).
    const force = req.body.force === true;
    const dupRow = force ? -1 : findRecentDuplicate(rows, table, note || category, amountNum, vnNowMs());
    if (dupRow >= 0) {
      return res.status(409).json({
        error: 'Khoản này vừa được ghi cách đây ít phút (cùng nội dung và số tiền). ' +
          'Kiểm tra lại bảng trước khi ghi tiếp.',
        duplicate: true,
        row: dupRow + 1
      });
    }
    let rowValues;
    try {
      rowValues = buildRowValues(table, { date, amount: amountNum, payer, category,
        note: note || (table.categoryCol >= 0 ? '' : category) });
    } catch (e) { return res.status(400).json({ error: e.message }); }

    // Hai request cùng lúc vào cùng bảng sẽ chạy tuần tự; bên trong
    // insertRowInTable còn đọc lại dòng đích trước khi ghi (chống ghi trùng).
    const result = await withLock(`${gid}|${table.key}`, () =>
      insertRowInTable(sheets, current.title, gid, table, rowValues, rows, current.protectedRanges, timings));

    // Dữ liệu vừa đổi → bỏ cache values để lần đọc sau thấy dòng mới
    invalidateValuesCache(current.title);

    const tLog = Date.now();
    await appendLog({
      user: req.user,
      action: 'ghi',
      sheet: current.title,
      table: table.key,
      row: result.insertedRow,
      date: String(rowValues[table.dateCol || 0] || ''),
      content: note || category || '',
      amount: amountNum,
      detail: (result.mode === 'fill' ? 'điền dòng trống' : 'chèn dòng mới') +
        (force ? ' (xác nhận trùng)' : '')
    });
    timings.log = Date.now() - tLog;

    // Cảnh báo nếu cột tiền đang là TEXT (Google lưu thành chuỗi → không cộng được)
    const warning = amountTypeWarning(table);

    // Token hoàn tác (5 phút) — gắn với đúng dòng vừa ghi
    // mode=fill: chỉ so các ô app đã ghi (công thức/checkbox có thể đổi mà không sao)
    const fpValues = result.mode === 'fill'
      ? result.writtenCols.map(c => (result.readBack || [])[c])
      : result.readBack;
    const undoToken = signUndo({
      gid,
      row: result.insertedRow,
      mode: result.mode,
      cols: result.writtenCols,
      fp: rowFingerprint(fpValues),
      exp: Date.now() + UNDO_TTL_MS
    });

    timings.total = Date.now() - t0;
    console.log('[write]', JSON.stringify(timings));
    res.json({ success: true, sheetTitle: current.title, ...result, undoToken, warning,
      payer: (payer === 'anh' || payer === 'em') ? payer : null,
      ...(weekAdjusted ? { weekAdjusted } : {}),
      ...(process.env.WRITE_TIMING === '1' ? { timings } : {}) });
  } catch (err) {
    console.error('[api]', req.id || '-', 'submit', err && err.message);
    await appendLog({ user: req.user, action: 'lỗi', detail: err.message });
    res.status(500).json(apiErrorBody(req, 'Lỗi khi ghi vào Google Sheet!', err));
  }
});

app.post('/api/undo', requireLogin, async (req, res) => {
  const payload = verifyUndo(req.body && req.body.token);
  if (!payload) {
    return res.status(400).json({
      error: 'Liên kết hoàn tác không hợp lệ hoặc đã hết hạn (5 phút).'
    });
  }

  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = findVisibleSheet(meta, payload.gid);
    if (!current) return res.status(400).json({ error: 'Không tìm thấy sheet để hoàn tác.' });

    const cur = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${current.title}'!A${payload.row}:J${payload.row}`
    });
    const row = (cur.data.values || [[]])[0] || [];

    if (rowFingerprint(payload.mode === 'fill' && Array.isArray(payload.cols)
      ? payload.cols.map(c => row[c])
      : row) !== payload.fp) {
      return res.status(409).json({
        error: 'Dòng này đã thay đổi (hoặc bị dịch) nên không hoàn tác tự động được. ' +
          'Bạn kiểm tra và xoá tay trong Sheet nhé.'
      });
    }

    // LUÔN xoá GIÁ TRỊ, KHÔNG xoá dòng:
    // xoá dòng làm công thức tham chiếu bị #REF! và lệch vị trí dòng tổng.
    const isFill = payload.mode === 'fill';
    const cols = Array.isArray(payload.cols) ? payload.cols : [];
    const ranges = (isFill && cols.length > 0)
      // Dòng có sẵn trong bảng (đã kéo công thức) → chỉ xoá các ô app đã ghi
      ? cols.map(c => `'${current.title}'!${colLetter(c + 1)}${payload.row}`)
      // Dòng app tự chèn → xoá cả dải A–J (gồm giá trị đã copy từ dòng trên)
      : [`'${current.title}'!A${payload.row}:J${payload.row}`];

    await sheets.spreadsheets.values.batchClear({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { ranges }
    });
    invalidateValuesCache(current.title);

    // bỏ luôn màu vàng highlight của dòng
    try {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{
            repeatCell: {
              range: {
                sheetId: payload.gid,
                startRowIndex: payload.row - 1, endRowIndex: payload.row,
                startColumnIndex: 0, endColumnIndex: 10
              },
              cell: { userEnteredFormat: { backgroundColor: NO_FILL_COLOR } },
              fields: 'userEnteredFormat.backgroundColor'
            }
          }]
        }
      });
    } catch (e) {
      console.warn('Không xoá được highlight:', e.message);
    }

    await appendLog({
      user: req.user, action: 'hoàn tác', sheet: current.title, row: payload.row,
      detail: isFill ? 'xoá nội dung dòng' : 'xoá giá trị dòng vừa chèn (giữ dòng)'
    });
    return res.json({ success: true, clearedRow: payload.row });
  } catch (err) {
    console.error('[api]', req.id || '-', 'undo', err && err.message);
    res.status(500).json(apiErrorBody(req, 'Không xoá được dòng.', err));
  }
});

app.get('/api/history/:tableKey', requireLogin, async (req, res) => {
  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const gid = resolveSheetId(req.query.sheetId, meta);
    const current = findVisibleSheet(meta, gid);
    if (!current) {
      return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
    }
    const rows = await readAllValues(sheets, current.title);
    const tables = detectTables(rows, current.tables || []);
    const table = tables.find(t => t.key === req.params.tableKey);
    if (!table) return res.status(404).json({ error: 'Không tìm thấy bảng ' + req.params.tableKey });

    const data = [];
    for (let i = table.lastDataRow; i > table.headerRow; i--) data.push(rows[i] || []);
    res.json({ sheetTitle: current.title, table, rows: data });
  } catch (err) {
    console.error('[api]', req.id || '-', 'history', err && err.message);
    res.status(500).json(apiErrorBody(req, 'Không đọc được lịch sử.', err));
  }
});

// Thống kê tháng — CHỈ ĐỌC: không ghi/xoá/đổi gì trên Sheet
app.get('/api/stats', requireLogin, async (req, res) => {
  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const gid = resolveSheetId(req.query.sheetId, meta);
    const current = findVisibleSheet(meta, gid);
    if (!current) {
      return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
    }

    if (isReadOnlySheet(current.title)) {
      return res.status(400).json({ error: 'Tab này chỉ đọc, không có số liệu chi tiêu.' });
    }

    const rows = await readAllValues(sheets, current.title);
    const tables = detectTables(rows, current.tables || []);
    if (tables.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bảng nào trong sheet này' });
    }

    const scope = pickExpenseScope(tables, req.query.tableKey);
    if (scope.tables.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bảng chi phí nào trong sheet này' });
    }

    const month = isValidMonth(req.query.month)
      ? String(req.query.month)
      : (monthKeyOfTitle(current.title) || currentMonthVN());
    const summary = summarizeMonthScope(rows, scope, month);
    const prevMonth = shiftMonth(month, -1);
    const prev = prevMonth ? summarizeMonthScope(rows, scope, prevMonth) : null;
    const previous = prev
      ? { month: prev.month, monthLabel: prev.monthLabel, total: prev.total, count: prev.count }
      : null;
    const nowMonth = currentMonthVN();
    const todayParts = parseDateParts(getTodayVN());
    const insights = buildInsights({ ...summary, previous }, {
      todayVN: getTodayVN(),
      nowMonth
    });

    // Mục tiêu của tháng: luôn dùng các bảng tuần (không phụ thuộc bảng đang xem).
    const goals = await goalsForMonth(sheets, rows, tables, month, current.sheetId);

    res.json({
      sheetTitle: current.title,
      tableKey: scope.key,
      label: scope.label,
      ...summary,
      previous,
      insights,
      goals,
      canEditGoals: canEditGoals(req.user),
      // Cho biểu đồ: tháng đang chạy chỉ cần vẽ tới hôm nay
      isCurrentMonth: month === nowMonth,
      todayDay: todayParts ? todayParts.d : 0,
      aiEnabled: isAiEnabled()
    });
  } catch (err) {
    console.error('[api]', req.id || '-', 'stats', err && err.message);
    res.status(500).json(apiErrorBody(req, 'Không đọc được số liệu tháng.', err));
  }
});

// Dùng cho test / giám sát (không phải API công khai)
app.SUBMIT_RATE_LIMIT = SUBMIT_RATE_LIMIT;
app.resetSubmitRateLimit = () => submitLimiter.reset();
};
