// =====================================================
// ROUTES / SUBMIT — ghi 1 khoản vào Sheet
//
// Tách khỏi routes/api.js để có chỗ cho chống ghi trùng (idempotency key):
//  - clientRequestId + isRetry → nếu khoản đã ghi thành công trước đó thì trả
//    lại kết quả cũ, KHÔNG ghi thêm dòng.
//  - force: true → bỏ qua bước trên (user xác nhận muốn ghi thêm khoản giống).
// =====================================================
const { SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, invalidateValuesCache
} = require('../sheets-client');
const { readBackRange, verifyWrittenRow } = require('../row-verify');
const {
  detectTables, isReadOnlySheet, buildRowValues, findRecentDuplicate,
  amountTypeWarning, normalizeCell
} = require('../tables');
const { pickTableForSubmit, pickWeekTable } = require('../table-options');
const { insertRowInTable } = require('../writer');
const { signUndo, rowFingerprint, UNDO_TTL_MS } = require('../undo');
const { appendLog } = require('../log');
const { withLock } = require('../lock');
const { vnNowMs, getTodayVN } = require('../time');
const { createLimiter, rateLimit } = require('../rate-limit');
const { requireLogin } = require('../auth');
const {
  monthMismatchResponse, tabMonthOfTitle, entryDateParts
} = require('../month-tab');
const { resolveSheetAccess, accessErrorMessage } = require('../sheet-access');
const { apiErrorBody } = require('../http-error');
const {
  normalizeRequestId, findLogByRequestId, rowStillMatches, findMatchingRowInTable
} = require('../idempotency');

// Giới hạn ghi: 20 lần/phút/người (in-memory, best-effort theo từng instance)
const SUBMIT_RATE_LIMIT = 20;
const SUBMIT_RATE_WINDOW_MS = 60 * 1000;
const submitLimiter = createLimiter({
  limit: SUBMIT_RATE_LIMIT,
  windowMs: SUBMIT_RATE_WINDOW_MS
});

function isReadBackMismatch(result) {
  return !!(result && result.verified === false && Array.isArray(result.warnings) &&
    result.warnings.some(w => /Dữ liệu đọc lại không khớp/.test(w)));
}

async function readRowBackFor(sheets, sheetTitle, table, rowNumber) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: readBackRange(sheetTitle, table, rowNumber)
  });
  const raw = (res.data.values || [[]])[0] || [];
  const startCol = table.startCol || 0;
  return startCol > 0 ? new Array(startCol).fill('').concat(raw) : raw;
}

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
    // force=true: user đã xác nhận muốn ghi thêm (2 khoản giống nhau thật)
    const force = req.body.force === true;

    if (!amountNum && !category && !note) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const sheets = getSheetsClient();
    const meta = await getSpreadsheetMeta(sheets);
    timings.meta = Date.now() - t0;
    const acc = resolveSheetAccess(req.user, sheetId, meta);
    const gid = acc.gid;
    const current = acc.sheet;
    if (!current) {
      return res.status(acc.forbidden ? 403 : 400).json({
        error: accessErrorMessage(acc, 'Không tìm thấy tab dữ liệu. Tải lại trang rồi chọn lại tab.')
      });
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
    // tabMonthOfTitle nhận cả tab copy/staging ("Bản sao của THÁNG 12")
    // để không tự chuyển tuần khi ngày ghi thuộc tháng khác.
    const tabMonth = tabMonthOfTitle(current.title);
    const focused = tableManual === true
      ? { table, adjusted: null }
      : pickWeekTable(tables, table,
        entryDateParts(date, tabMonth && tabMonth.year, tabMonth), tabMonth);
    table = focused.table;
    const weekAdjusted = focused.adjusted;

    // Chống ghi trùng do RETRY: lần ghi trước có thể đã thành công nhưng client
    // mất phản hồi (timeout/mất mạng). Cùng clientRequestId + đúng tab + dòng
    // vẫn còn nội dung đó → trả kết quả cũ, không ghi thêm.
    const requestId = normalizeRequestId(req.body.clientRequestId);
    const isRetry = req.body.isRetry === true;
    if (requestId && isRetry && !force) {
      // Lỗi khi đọc log (tab đổi tên, mạng…) không được chặn việc ghi:
      // cứ ghi bình thường, bước chống trùng 2 phút phía dưới vẫn bảo vệ.
      let logHit = null;
      try {
        logHit = await findLogByRequestId(sheets, requestId);
        if (logHit && normalizeCell(logHit.sheet) === normalizeCell(current.title) &&
            await rowStillMatches(sheets, logHit, table)) {
          return res.json({
            success: true,
            duplicated: true,
            sheetTitle: current.title,
            tableKey: table.key,
            label: table.label,
            insertedRow: logHit.row
          });
        }
      } catch (e) {
        console.warn('[submit] bỏ qua kiểm tra trùng:', e.message);
      }
      // Dự phòng: lần ghi trước đã vào Sheet nhưng NHẬT KÝ chưa ghi được
      // (log lỗi) → tìm dòng khớp đúng nội dung/số tiền/ngày trong bảng.
      if (!logHit) {
        const matched = findMatchingRowInTable(rows, table, {
          date,
          amount: amountNum,
          content: note || (table.categoryCol >= 0 ? '' : category) || '',
          payer,
          category
        });
        if (matched) {
          return res.json({
            success: true,
            duplicated: true,
            sheetTitle: current.title,
            tableKey: table.key,
            label: table.label,
            insertedRow: matched
          });
        }
      }
    }

    // Chống ghi trùng: cùng nội dung + số tiền vừa được ghi trong 2 phút
    // (trường hợp mạng lỗi, người dùng bấm ghi lại lần nữa).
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

    // Hai request cùng lúc vào cùng TAB sẽ chạy tuần tự (khoá theo tab để
    // cũng khoá chung với /api/undo). Đọc lại values TƯƠI bên trong khoá để
    // request trước (cùng instance) vừa ghi xong thì request sau thấy ngay
    // dòng mới, không chọn trùng dòng trống / chèn lệch dòng.
    const outcome = await withLock(`tab:${gid}`, async () => {
      const freshRows = await readAllValues(sheets, current.title, { fresh: true });
      const freshTables = detectTables(freshRows, current.tables || []);
      const freshTable = freshTables.find(t => t.key === table.key) || table;
      if (!force) {
        const dup = findRecentDuplicate(freshRows, freshTable, note || category, amountNum, vnNowMs());
        if (dup >= 0) return { duplicateRow: dup + 1 };
      }
      const inserted = await insertRowInTable(sheets, current.title, gid, freshTable,
        rowValues, freshRows, current.protectedRanges, timings,
        { rowCount: current.rowCount });

      // Gia cố ghi đồng thời khác instance: nếu đọc lại bị lệch, thử đối chiếu
      // xem dữ liệu của mình có nằm ở dòng khác không (do instance khác chèn
      // lệch dòng). Tìm thấy & dữ liệu khớp → coi như thành công, ký undo đúng dòng.
      if (isReadBackMismatch(inserted)) {
        const entry = {
          date,
          amount: amountNum,
          content: note || (freshTable.categoryCol >= 0 ? '' : category) || '',
          payer,
          category
        };
        const afterRows = await readAllValues(sheets, current.title, { fresh: true });
        const afterTables = detectTables(afterRows, current.tables || []);
        const afterTable = afterTables.find(t => t.key === freshTable.key) || freshTable;
        const matched = findMatchingRowInTable(afterRows, afterTable, entry);
        if (matched > 0) {
          try {
            const readBack = await readRowBackFor(sheets, current.title, afterTable, matched);
            const mismatch = verifyWrittenRow(afterTable, rowValues, inserted.writtenCols, readBack);
            if (!mismatch) {
              return {
                result: {
                  ...inserted,
                  insertedRow: matched,
                  readBack,
                  verified: true,
                  warnings: (inserted.warnings || [])
                    .filter(w => !/Dữ liệu đọc lại không khớp/.test(w)),
                  reconciled: true
                }
              };
            }
          } catch (e) { /* giữ kết quả cũ nếu không đọc lại được */ }
        }
        // Chỉ chèn lại khi mode insert (dòng có thể bị mất/đẩy lệch do instance khác)
        if (inserted.mode === 'insert' && matched === 0) {
          const retried = await insertRowInTable(sheets, current.title, gid, afterTable,
            rowValues, afterRows, current.protectedRanges, timings,
            { rowCount: current.rowCount });
          return { result: retried };
        }
      }
      return { result: inserted };
    });
    if (outcome.duplicateRow) {
      return res.status(409).json({
        error: 'Khoản này vừa được ghi cách đây ít phút (cùng nội dung và số tiền). ' +
          'Kiểm tra lại bảng trước khi ghi tiếp.',
        duplicate: true,
        row: outcome.duplicateRow
      });
    }
    const result = outcome.result;

    // Dữ liệu vừa đổi → bỏ cache values để lần đọc sau thấy dòng mới
    invalidateValuesCache(current.title);

    // Dòng đã vào Sheet — các bước phụ dưới đây KHÔNG được biến thành lỗi 500
    const warnings = Array.isArray(result.warnings) ? [...result.warnings] : [];
    const tLog = Date.now();
    const logged = await appendLog({
      user: req.user,
      action: 'ghi',
      sheet: current.title,
      table: table.key,
      row: result.insertedRow,
      date: String(rowValues[table.dateCol || 0] || ''),
      content: note || category || '',
      amount: amountNum,
      requestId,
      detail: (result.mode === 'fill' ? 'điền dòng trống' : 'chèn dòng mới') +
        (force ? ' (xác nhận trùng)' : '') +
        (warnings.length ? ' | cảnh báo: ' + warnings.join('; ') : '')
    });
    timings.log = Date.now() - tLog;
    if (!logged) warnings.push('Không ghi được NHẬT KÝ (khoản đã vào Sheet, đừng gửi lại).');

    // Cảnh báo nếu cột tiền đang là TEXT (Google lưu thành chuỗi → không cộng được)
    const warning = amountTypeWarning(table);

    // Token hoàn tác (5 phút) — gắn với đúng dòng vừa ghi.
    // Không đọc lại được dòng thì bỏ token (không ký vân tay rỗng).
    let undoToken = null;
    if (result.verified !== false && Array.isArray(result.readBack) && result.readBack.length > 0) {
      const fpValues = result.mode === 'fill'
        ? result.writtenCols.map(c => result.readBack[c])
        : result.readBack;
      const colCount = (table.columnNames || []).length || 10;
      undoToken = signUndo({
        gid,
        row: result.insertedRow,
        mode: result.mode,
        cols: result.writtenCols,
        startCol: table.startCol || 0,
        endCol: (table.startCol || 0) + colCount - 1,
        fp: rowFingerprint(fpValues),
        exp: Date.now() + UNDO_TTL_MS
      });
    }

    timings.total = Date.now() - t0;
    console.log('[write]', JSON.stringify(timings));
    res.json({ success: true, sheetTitle: current.title, ...result, undoToken, warning, warnings,
      payer: (payer === 'anh' || payer === 'em') ? payer : null,
      ...(weekAdjusted ? { weekAdjusted } : {}),
      ...(process.env.WRITE_TIMING === '1' ? { timings } : {}) });
  } catch (err) {
    console.error('[api]', req.id || '-', 'submit', err && err.message);
    try {
      await appendLog({ user: req.user, action: 'lỗi', detail: err.message });
    } catch (e) { /* nhật ký lỗi không được che lỗi gốc */ }
    res.status(500).json(apiErrorBody(req, 'Lỗi khi ghi vào Google Sheet!', err));
  }
});

// Dùng cho test / giám sát (không phải API công khai)
app.SUBMIT_RATE_LIMIT = SUBMIT_RATE_LIMIT;
app.resetSubmitRateLimit = () => submitLimiter.reset();
};
