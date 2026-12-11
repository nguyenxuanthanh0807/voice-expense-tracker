// =====================================================
// ROUTES / API — danh sách tab/bảng, ghi, hoàn tác, lịch sử
// =====================================================
const { SHEET_GID, SPREADSHEET_ID, NO_FILL_COLOR } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, listSheets, invalidateValuesCache
} = require('../sheets-client');
const {
  detectTables, isReadOnlySheet, buildRowValues, findRecentDuplicate, colLetter
} = require('../tables');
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

// Giới hạn ghi: 20 lần/phút/người (in-memory, best-effort theo từng instance)
const SUBMIT_RATE_LIMIT = 20;
const SUBMIT_RATE_WINDOW_MS = 60 * 1000;
const submitLimiter = createLimiter({
  limit: SUBMIT_RATE_LIMIT,
  windowMs: SUBMIT_RATE_WINDOW_MS
});

module.exports = function register(app) {
app.get('/api/sheets', requireLogin, async (req, res) => {
  try {
    const sheets = getSheetsClient();
    const list = (await listSheets(sheets)).map(s => ({
      ...s, readOnly: isReadOnlySheet(s.title)
    }));
    res.json({ sheets: list, defaultSheetId: SHEET_GID });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/tables', requireLogin, async (req, res) => {
  try {
    const gid = Number(req.query.sheetId) || SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid);
    if (!current) {
      return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
    }
    const rows = await readAllValues(sheets, current.title);
    const readOnly = isReadOnlySheet(current.title);
    const tables = readOnly ? [] : detectTables(rows, current.tables || []);
    res.json({ sheetTitle: current.title, readOnly, tables });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/submit-expense', requireLogin,
  rateLimit(submitLimiter,
    req => (req.user && req.user.email) || 'unknown',
    `Bạn ghi quá nhanh (tối đa ${SUBMIT_RATE_LIMIT} lần/phút). Chờ chút rồi thử lại.`),
  async (req, res) => {
  try {
    const t0 = Date.now(), timings = {};
    // payer: parser đã tách "anh/em trả" nhưng app chưa dùng để chọn cột
    // (dành cho tính năng "chọn ai chi ngay khi nói" — P5)
    const { date, category, amount, payer, note, sheetId, tableKey } = req.body;
    const amountNum = Number(amount) || 0;

    if (!amountNum && !category && !note) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const gid = Number(sheetId) > 0 ? Number(sheetId) : SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    timings.meta = Date.now() - t0;
    const current = meta.find(m => m.sheetId === gid);
    if (!current) {
      return res.status(400).json({ error: 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.' });
    }

    // Tab hệ thống / tổng hợp / biểu mẫu là chỉ đọc → không ghi chi tiêu
    if (isReadOnlySheet(current.title)) {
      return res.status(400).json({ error: 'Tab này chỉ đọc, không ghi chi tiêu vào được.' });
    }

    const rows = await readAllValues(sheets, current.title);
    timings.read = Date.now() - t0 - timings.meta;
    const tables = detectTables(rows, current.tables || []);
    if (tables.length === 0) {
      return res.status(400).json({ error: 'Không tìm thấy bảng nào trong sheet này' });
    }

    let table = tables.find(t => t.key === String(tableKey));
    if (!table) table = tables.find(t => t.kind === 'expense') || tables[0];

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
      rowValues = buildRowValues(table, {
        date, amount: amountNum, payer, category,
        note: note || (table.categoryCol >= 0 ? '' : category)
      });
    } catch (e) {
      return res.status(400).json({ error: e.message });
    }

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
    let warning = null;
    if (table.amountCol >= 0 && table.amountColType === 'TEXT') {
      const colName = String(table.columnNames[table.amountCol] || 'Tiền chi').trim();
      warning = `Cột "${colName}" đang là kiểu TEXT nên số tiền không cộng được. ` +
        'Trong Google Sheets: bấm tiêu đề cột → Change type → Currency.';
    }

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
      ...(process.env.WRITE_TIMING === '1' ? { timings } : {}) });
  } catch (err) {
    console.error('Submit error:', err);
    await appendLog({ user: req.user, action: 'lỗi', detail: err.message });
    res.status(500).json({ error: 'Lỗi khi ghi vào Google Sheet!', detail: err.message });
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
    const current = meta.find(m => m.sheetId === payload.gid);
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
    console.error('Undo error:', err);
    res.status(500).json({ error: 'Không xoá được dòng.', detail: err.message });
  }
});

app.get('/api/history/:tableKey', requireLogin, async (req, res) => {
  try {
    const gid = Number(req.query.sheetId) > 0 ? Number(req.query.sheetId) : SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid);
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
    res.status(500).json({ error: err.message });
  }
});

// Thống kê tháng — CHỈ ĐỌC: không ghi/xoá/đổi gì trên Sheet
app.get('/api/stats', requireLogin, async (req, res) => {
  try {
    const gid = Number(req.query.sheetId) > 0 ? Number(req.query.sheetId) : SHEET_GID;
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const current = meta.find(m => m.sheetId === gid);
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

    const month = isValidMonth(req.query.month) ? String(req.query.month) : currentMonthVN();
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
    res.status(500).json({ error: err.message });
  }
});

// Dùng cho test / giám sát (không phải API công khai)
app.SUBMIT_RATE_LIMIT = SUBMIT_RATE_LIMIT;
app.resetSubmitRateLimit = () => submitLimiter.reset();
};
