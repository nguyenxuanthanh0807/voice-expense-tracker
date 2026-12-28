// =====================================================
// ROUTES / API — hoàn tác, lịch sử, thống kê
// (ghi chi tiêu nằm ở routes/submit.js)
// =====================================================
const { SPREADSHEET_ID, NO_FILL_COLOR } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const { detectTables, isReadOnlySheet, colLetter } = require('../tables');
const { verifyUndo, rowFingerprint } = require('../undo');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { getTodayVN } = require('../time');
const {
  isValidMonth, currentMonthVN, shiftMonth, parseDateParts
} = require('../stats');
const { pickExpenseScope, summarizeMonthScope } = require('../stats-scope');
const { monthlyProfit } = require('../monthly-profit');
const { buildInsights } = require('../insights');
const { isAiEnabled } = require('../ai-advice');
const { goalsForMonth } = require('../goals-store');
const { requireLogin, canEditGoals } = require('../auth');
const { monthKeyOfTitle } = require('../month-tab');
const { resolveSheetAccess, accessErrorMessage } = require('../sheet-access');
const { apiErrorBody } = require('../http-error');
const { setValidation } = require('../sheet-style');
const { readListRule } = require('../column-rule');
const { TRAVEL_CATEGORIES } = require('../sheet-templates');
const { isProtectedCell } = require('../format');

/**
 * Gắn lại checkbox "Ai Chi" + dropdown "Nhóm" cho dòng vừa xoá
 * (values.clear có thể làm mất data validation của ô).
 */
async function restoreRowValidations(sheets, current, payload, isFill, cols,
  startCol, endCol) {
  const rows = await readAllValues(sheets, current.title, { fresh: true });
  const tables = detectTables(rows, current.tables || []);
  const rowNo = payload.row;
  // Sau khi xoá, dòng vừa ghi (thường ngay dưới dữ liệu) có thể nằm ngoài
  // lastDataRow vì bảng co lại → chấp nhận thêm 1 dòng kế tiếp.
  const table = tables.find(t => rowNo >= t.headerRow + 2 && rowNo <= t.lastDataRow + 2);
  if (!table) return;
  const cleared = c => (isFill && cols.length > 0
    ? cols.includes(c)
    : (c >= startCol && c <= endCol));
  const protections = current.protectedRanges || [];
  const can = c => Number.isInteger(c) && c >= 0 && cleared(c)
    && !isProtectedCell(protections, payload.gid, rowNo - 1, c);
  const requests = [];
  if (can(table.payerCol)) {
    requests.push(setValidation(payload.gid, rowNo - 1, rowNo,
      table.payerCol, table.payerCol + 1, {
        condition: { type: 'BOOLEAN' }, showCustomUi: true, strict: true
      }));
  }
  if (can(table.categoryCol)) {
    let dv = null;
    try {
      const sampleRow = table.headerRow + 2;
      dv = await readListRule(sheets, SPREADSHEET_ID, current.title,
        table.categoryCol, sampleRow, sampleRow);
    } catch (e) { dv = null; }
    const rule = dv || {
      condition: {
        type: 'ONE_OF_LIST',
        values: TRAVEL_CATEGORIES.map(v => ({ userEnteredValue: v }))
      },
      showCustomUi: true,
      strict: false
    };
    requests.push(setValidation(payload.gid, rowNo - 1, rowNo,
      table.categoryCol, table.categoryCol + 1, rule));
  }
  if (!requests.length) return;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
}

/**
 * Xoá GIÁ TRỊ của dòng vừa ghi (KHÔNG xoá dòng — xoá dòng làm công thức #REF!).
 * Chạy trong khoá `tab:<gid>` để không chen giữa lúc request ghi đang chạy.
 */
async function undoRow(req, res, payload) {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets);
  const acc = resolveSheetAccess(req.user, payload.gid, meta);
  const current = acc.sheet;
  if (!current) {
    return res.status(acc.forbidden ? 403 : 400).json({
      error: accessErrorMessage(acc, 'Không tìm thấy sheet để hoàn tác.')
    });
  }
  if (isReadOnlySheet(current.title)) {
    return res.status(400).json({ error: 'Tab này chỉ đọc, không hoàn tác được.' });
  }

  // Token mới lưu phạm vi bảng (startCol/endCol); token cũ mặc định A–J
  const startCol = Number.isInteger(payload.startCol) ? payload.startCol : 0;
  const endCol = Number.isInteger(payload.endCol) ? payload.endCol : 9;
  const cur = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${current.title}'!${colLetter(startCol + 1)}${payload.row}:` +
      `${colLetter(endCol + 1)}${payload.row}`
  });
  const raw = (cur.data.values || [[]])[0] || [];
  const row = startCol > 0 ? new Array(startCol).fill('').concat(raw) : raw;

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
    // Dòng app tự chèn → xoá cả phạm vi bảng (gồm giá trị đã copy từ dòng trên)
    : [`'${current.title}'!${colLetter(startCol + 1)}${payload.row}:` +
      `${colLetter(endCol + 1)}${payload.row}`];

  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { ranges }
  });
  invalidateValuesCache(current.title);

  // values.clear có thể xoá checkbox/dropdown → gắn lại
  try {
    await restoreRowValidations(sheets, current, payload, isFill, cols,
      startCol, endCol);
  } catch (e) {
    console.warn('Không gắn lại được checkbox/dropdown:', e.message);
  }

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
              startColumnIndex: startCol, endColumnIndex: endCol + 1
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
}

module.exports = function register(app) {
app.post('/api/undo', requireLogin, async (req, res) => {
  const payload = verifyUndo(req.body && req.body.token);
  if (!payload) {
    return res.status(400).json({
      error: 'Liên kết hoàn tác không hợp lệ hoặc đã hết hạn (5 phút).'
    });
  }

  try {
    await withLock(`tab:${payload.gid}`, () => undoRow(req, res, payload));
  } catch (err) {
    console.error('[api]', req.id || '-', 'undo', err && err.message);
    if (!res.headersSent) {
      res.status(500).json(apiErrorBody(req, 'Không xoá được dòng.', err));
    }
  }
});

app.get('/api/history/:tableKey', requireLogin, async (req, res) => {
  try {
    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    const acc = resolveSheetAccess(req.user, req.query.sheetId, meta);
    const current = acc.sheet;
    if (!current) {
      return res.status(acc.forbidden ? 403 : 400).json({
        error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.')
      });
    }
    const rows = await readAllValues(sheets, current.title);
    const tables = detectTables(rows, current.tables || []);
    const table = tables.find(t => t.key === req.params.tableKey);
    if (!table) return res.status(404).json({ error: 'Không tìm thấy bảng ' + req.params.tableKey });

    const data = [];
    for (let i = table.headerRow + 1; i <= table.lastDataRow; i++) data.push(rows[i] || []);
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
    const acc = resolveSheetAccess(req.user, req.query.sheetId, meta);
    const current = acc.sheet;
    if (!current) {
      return res.status(acc.forbidden ? 403 : 400).json({
        error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.')
      });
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
    const tabMonth = monthKeyOfTitle(current.title);
    // Thu nhập gắn với cả tab tháng → chỉ tính lời/lỗ khi tháng xem trùng tháng tab
    const profit = (!tabMonth || tabMonth === month)
      ? monthlyProfit(rows, tables, month)
      : null;
    const todayParts = parseDateParts(getTodayVN());
    const monthMatch = /^(\d{4})-(\d{2})$/.exec(month);
    const todayDay = todayParts && monthMatch &&
      Number(monthMatch[1]) === todayParts.y && Number(monthMatch[2]) === todayParts.m
      ? todayParts.d : 0;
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
      profit,
      insights,
      goals,
      canEditGoals: canEditGoals(req.user),
      // Cho biểu đồ: tháng đang chạy chỉ cần vẽ tới hôm nay
      isCurrentMonth: month === nowMonth,
      todayDay,
      aiEnabled: isAiEnabled()
    });
  } catch (err) {
    console.error('[api]', req.id || '-', 'stats', err && err.message);
    res.status(500).json(apiErrorBody(req, 'Không đọc được số liệu tháng.', err));
  }
});
};
