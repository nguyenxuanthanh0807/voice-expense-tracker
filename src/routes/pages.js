// =====================================================
// ROUTES / PAGES — trang chủ và dashboard
// =====================================================
const { SHEET_GID, SPREADSHEET_ID } = require('../config');
const {
  getSheetsClient, getSpreadsheetMeta, readAllValues, readColumnOptions
} = require('../sheets-client');
const {
  detectTables, isReadOnlySheet, isBackupSheet, isSystemSheet,
  normalizeCell, colLetter, amountTypeWarning
} = require('../tables');
const { visibleSheets, findVisibleSheet } = require('../sheet-meta');
const {
  sheetsForUser, canAccessSheet, userSeesAllSheets, NO_SHEET_ACCESS_MSG
} = require('../sheet-access');
const {
  serialToVN, getTodayVN, getYesterdayVN, normalizeDateKey, vnNowMs
} = require('../time');
const { editWindowMs, canEditRow } = require('../entry-edit');
const { readLog } = require('../log');
const { currentMonthVN } = require('../stats');
const {
  summarizeTable, payerColumnOf, payerValue, rowAmount
} = require('../table-totals');
const { buildTableOptions, weekOf } = require('../table-options');
const { requireLogin, authRequired, GOOGLE_CLIENT_ID, canManageSheets } = require('../auth');
const { TEMPLATES, TRAVEL_CATEGORIES } = require('../sheet-templates');
const { defaultSheetId, sortSheetsForPicker, monthRolloverWarning,
  hiddenCurrentMonth, parseMonthTab, monthOfDate } = require('../month-tab');

const { formatNumber: formatTotal } = require('../../shared/format');

module.exports = function register(app) {
app.get('/', (req, res) => {
  if (req.user && authRequired()) return res.redirect('/dashboard');
  res.render('welcome', {
    title: 'Voice Expense Tracker',
    googleClientId: GOOGLE_CLIENT_ID,
    loggedIn: !!req.user,
    user: req.user || null,
    error: req.query.error || ''
  });
});

app.get('/dashboard', requireLogin, async (req, res) => {
  let recent = [];
  let sheetTitle = '—';
  let warning = String(req.query.denied || '') === '1' ? NO_SHEET_ACCESS_MSG : null;
  let canShareSheet = false;
  let loadError = null;
  let skippedWarning = null;
  let monthWarning = null;
  let hiddenMonth = null;
  let sheetList = [];
  let tables = [];
  let currentSheetId = Number(req.query.sheetId) || SHEET_GID;
  let currentTableKey = req.query.tableKey || null;
  let historyCols = [];
  let headerRowValues = [];
  let recentBy = [];
  let recentMeta = [];
  let payerCol = -1;
  let categoryCol = -1;
  let categoryOptions = [];
  let totals = null;
  let totalText = {};
  let tableOptions = [];
  let currentTableLabel = '';
  let tablePicked = false;
  let sheetMonth = null;
  let historyLimit = 0;
  let historyMoreUrl = '';

  try {
    const requestedSheetId = Number(req.query.sheetId) > 0 ? Number(req.query.sheetId) : null;
    const sheets = getSheetsClient();
    let meta = await getSpreadsheetMeta(sheets);
    // Tab vừa tạo có thể chưa có trong cache 10 giây → đọc lại 1 lần.
    if (requestedSheetId && meta.length > 0 &&
        !meta.some(m => m.sheetId === requestedSheetId)) {
      meta = await getSpreadsheetMeta(sheets, { fresh: true });
    }
    const allowedMeta = sheetsForUser(req.user, meta);
    sheetList = sortSheetsForPicker(allowedMeta
      .filter(m => !isBackupSheet(m.title))
      .map(m => ({
        sheetId: m.sheetId, title: m.title, index: m.index,
        readOnly: isReadOnlySheet(m.title)
      })));

    // Tab có thật nhưng chưa chia sẻ cho user → về dashboard (mở sổ được phép) kèm thông báo.
    const requestedVisible = requestedSheetId ? findVisibleSheet(meta, requestedSheetId) : null;
    if (requestedVisible && !canAccessSheet(req.user, requestedVisible)) {
      return res.redirect('/dashboard?denied=1');
    }

    // Không chọn tab cụ thể → mở tab tháng hiện tại (nếu đúng quy ước).
    // User được chia sẻ sổ → mở sổ đầu tiên được phép (không nhảy tab tháng).
    // Tab đang ẩn trong Google Sheets bị bỏ qua ở mọi bước.
    const autoGid = defaultSheetId(meta);
    const requested = requestedVisible;
    const autoSheet = userSeesAllSheets(req.user)
      ? (autoGid != null ? findVisibleSheet(meta, autoGid) : null)
      : (allowedMeta.find(m => !isReadOnlySheet(m.title)) || allowedMeta[0] || null);
    const pinnedSheet = userSeesAllSheets(req.user) ? findVisibleSheet(meta, SHEET_GID) : null;
    const firstVisible = (userSeesAllSheets(req.user) ? visibleSheets(meta) : allowedMeta)[0] || null;

    if (requested) {
      currentSheetId = requested.sheetId;
    } else if (autoSheet) {
      currentSheetId = autoSheet.sheetId;
    } else if (pinnedSheet) {
      currentSheetId = pinnedSheet.sheetId;
    } else if (firstVisible) {
      currentSheetId = firstVisible.sheetId;
    }

    const current = requested || autoSheet || pinnedSheet || firstVisible || null;
    if (!current) {
      sheetTitle = '—';
      if (!warning) warning = NO_SHEET_ACCESS_MSG;
    } else {
    canShareSheet = !!(canManageSheets(req.user) && !isReadOnlySheet(current.title) &&
      !isSystemSheet(current.title) && !isBackupSheet(current.title));
    sheetTitle = current.title;

    // Khách tự chọn bảng/tuần ở ô chọn → tôn trọng lựa chọn đó (không tự
    // nhảy tuần theo ngày). "picked=1" do switchTable() gắn vào URL.
    tablePicked = String(req.query.picked || '') === '1';

    // Tháng của tab để tính khoảng ngày từng tuần + ngày mặc định khi ghi
    // (tab "THÁNG 12" không có năm → lấy năm hiện tại theo giờ VN).
    const tabMonth = parseMonthTab(sheetTitle);
    const todayMonth = monthOfDate(getTodayVN());
    sheetMonth = tabMonth
      ? { month: tabMonth.month, year: tabMonth.year || (todayMonth && todayMonth.year) }
      : null;

    const rows = await readAllValues(sheets, sheetTitle);
    const readOnly = isReadOnlySheet(sheetTitle);
    tables = readOnly ? [] : detectTables(rows, current.tables || []);
    monthWarning = readOnly ? null : monthRolloverWarning(meta, currentSheetId, getTodayVN());
    if (monthWarning && canManageSheets(req.user)) {
      const h = hiddenCurrentMonth(meta, { todayVN: getTodayVN() });
      if (h) hiddenMonth = { sheetId: h.sheetId, title: h.title };
    }

    if (!readOnly && tables.skipped && tables.skipped.length > 0) {
      skippedWarning = `Bỏ qua ${tables.skipped.length} bảng ngoài vùng cột A–J: ` +
        tables.skipped.map(t => `${t.name} (${t.reason})`).join('; ') + '.';
    }

    if (readOnly) {
      warning = `Tab "${sheetTitle}" chỉ đọc — chọn tab tháng để ghi chi tiêu.`;
    } else if (tables.length === 0) {
      warning = skippedWarning || `Không nhận ra bảng nào trong sheet "${sheetTitle}".`;
    } else {
      let table = tables.find(t => t.key === String(currentTableKey));
      if (!table) table = tables.find(t => t.kind === 'expense') || tables[0];
      currentTableKey = table.key;
      tableOptions = buildTableOptions(tables, currentTableKey, sheetMonth);
      currentTableLabel = (tableOptions.find(o => o.selected) || {}).label || table.label;
      headerRowValues = rows[table.headerRow] || [];

      // Cảnh báo nếu cột tiền của Table đang là TEXT (không cộng được)
      warning = [amountTypeWarning(table), skippedWarning].filter(Boolean).join(' ') || null;

      // Cột hiển thị: chỉ cột có tiêu đề thật, ẩn cột "Đã phê duyệt" (để trống chờ duyệt)
      const cols = [];
      const maxCol = Math.min(table.columnNames.length, 10);
      for (let i = 0; i < maxCol; i++) {
        const label = String(headerRowValues[i] || table.columnNames[i] || '').trim();
        if (!label) continue;
        if (normalizeCell(label).includes('phê duyệt')) continue;
        cols.push({ i, label });
      }
      if (cols.length === 0) {
        for (let i = 0; i < 6; i++) cols.push({ i, label: `Cột ${colLetter(i + 1)}` });
      }
      historyCols = cols;

      // Hiển thị ngày + giờ: đọc giá trị thô của cột ngày để lấy phần giờ
      const dateTimes = {};
      try {
        const dc = colLetter((table.dateCol || 0) + 1);
        const raw = await sheets.spreadsheets.values.get({
          spreadsheetId: SPREADSHEET_ID,
          // đọc tới dòng dữ liệu cuối của bảng (không cắt ở 300 như trước)
          range: `'${sheetTitle}'!${dc}1:${dc}${table.lastDataRow + 1}`,
          valueRenderOption: 'UNFORMATTED_VALUE'
        });
        (raw.data.values || []).forEach((r, i) => {
          const v = r && r[0];
          if (typeof v === 'number' && v % 1 !== 0) dateTimes[i] = serialToVN(v);
        });
      } catch (e) {
        // không có giờ cũng không sao
      }

      const recentRowNos = [];
      // Bảng tuần: hiện đủ dòng để còn tích "Ai Chi"; bảng khác giới hạn cho nhẹ
      const baseLimit = weekOf(table) > 0 ? 100 : 30;
      const requestedLimit = Number(req.query.historyLimit) || 0;
      historyLimit = Math.min(500, Math.max(10, requestedLimit || baseLimit));
      const rowDateCol = table.dateCol || 0;
      const rowNoteCol = table.noteCol >= 0 ? table.noteCol : -1;
      let rowIdx = table.lastDataRow;
      for (; rowIdx > table.headerRow && recent.length < historyLimit; rowIdx--) {
        const row = (rows[rowIdx] || []).slice();
        // Bỏ dòng chỉ có công thức/checkbox: chưa có ngày, nội dung và số tiền
        const hasDate = String(row[rowDateCol] == null ? '' : row[rowDateCol]).trim() !== '';
        const hasNote = rowNoteCol >= 0 &&
          String(row[rowNoteCol] == null ? '' : row[rowNoteCol]).trim() !== '';
        if (!hasDate && !hasNote && !(rowAmount(row, table) > 0)) continue;
        if (dateTimes[rowIdx]) row[rowDateCol] = dateTimes[rowIdx];
        recent.push(row);
        recentRowNos.push(rowIdx + 1);
      }
      // Sheet xếp dòng cũ ở trên, dòng mới ở dưới → app hiển thị cùng thứ tự
      recent.reverse();
      recentRowNos.reverse();
      const hasMore = recent.length >= historyLimit && rowIdx > table.headerRow;
      if (hasMore && historyLimit < 500) {
        const nextLimit = Math.min(500, historyLimit + baseLimit);
        historyMoreUrl = `/dashboard?sheetId=${encodeURIComponent(currentSheetId)}` +
          `&tableKey=${encodeURIComponent(table.key)}&historyLimit=${nextLimit}` +
          (tablePicked ? '&picked=1' : '');
      }

      // Ai đã nhập? Ghép với tab NHẬT KÝ theo (tab | bảng | ngày ghi)
      try {
        const logRows = await readLog(sheets, 300);
        const byKey = {};     // tab | bảng | ngày giờ | nội dung
        const byDate = {};    // tab | bảng | ngày giờ (dự phòng)
        for (const r of logRows) {
          if (normalizeCell((r || [])[3]) !== 'ghi') continue;
          const base = `${normalizeCell((r || [])[4])}|${normalizeCell((r || [])[5])}|${normalizeDateKey((r || [])[7])}`;
          const email = String((r || [])[1] || '').trim();
          const noteKey = `${base}|${normalizeCell((r || [])[8])}`;
          if (!byKey[noteKey]) byKey[noteKey] = email;
          if (!byDate[base]) byDate[base] = email;
        }
        const dcol = table.dateCol || 0;
        const ncol = table.noteCol >= 0 ? table.noteCol : -1;
        recentBy = recent.map(row => {
          const base = `${normalizeCell(sheetTitle)}|${normalizeCell(table.key)}|${normalizeDateKey(row[dcol])}`;
          const noteKey = ncol >= 0 ? `${base}|${normalizeCell(row[ncol])}` : base;
          return byKey[noteKey] || byDate[base] || '';
        });
      } catch (e) {
        // không ghép được cũng không sao
      }

      // Dòng TỔNG (giống dòng tổng trong Google Sheets) + cột checkbox "Ai Chi"
      payerCol = payerColumnOf(table);
      categoryCol = table.categoryCol >= 0 ? table.categoryCol : -1;
      if (categoryCol >= 0) {
        try {
          categoryOptions = await readColumnOptions(sheets, sheetTitle, categoryCol);
        } catch (e) {
          categoryOptions = [];
        }
        if (categoryOptions.length === 0) categoryOptions = TRAVEL_CATEGORIES;
      }

      // Đưa cột "Ai Chi" lên ngay sau NGÀY để bấm được ngay trên điện thoại
      // (giữ nguyên thứ tự các cột còn lại)
      const payerIdx = historyCols.findIndex(c => c.i === payerCol);
      if (payerIdx > 1) {
        const [payerColDef] = historyCols.splice(payerIdx, 1);
        historyCols.splice(1, 0, payerColDef);
      }

      totals = summarizeTable(rows, table);
      Object.keys(totals.sums).forEach(k => { totalText[k] = formatTotal(totals.sums[k]); });
      const editWin = editWindowMs();
      recentMeta = recent.map((row, k) => {
        const dateText = String(row[rowDateCol] == null ? '' : row[rowDateCol]).trim();
        const noteCol = table.noteCol >= 0 ? table.noteCol : 5;
        const noteText = String(row[noteCol] == null ? '' : row[noteCol]).trim();
        return {
          row: recentRowNos[k],
          payer: payerValue(payerCol >= 0 ? row[payerCol] : null) === true,
          amount: rowAmount(row, table),
          date: dateText,
          note: noteText,
          category: categoryCol >= 0
            ? String(row[categoryCol] == null ? '' : row[categoryCol]).trim() : '',
          editable: canEditRow(req.user, dateText, vnNowMs(), editWin)
        };
      });
    }
    }
    if (String(req.query.denied || '') === '1') warning = NO_SHEET_ACCESS_MSG;
  } catch (err) {
    console.error('[dashboard]', req.id || '-', err && err.message);
    loadError = 'Không đọc được dữ liệu từ Google Sheet. Kiểm tra kết nối mạng rồi thử lại.';
  }

  res.render('dashboard', {
    title: 'Dashboard',
    sheetTitle,
    sheetList,
    currentSheetId,
    tables,
    currentTableKey,
    tableOptions,
    currentTableLabel,
    tablePicked,
    sheetMonth,
    historyCols,
    recent,
    recentBy,
    recentMeta,
    payerCol,
    categoryCol,
    categoryOptions,
    totals,
    totalText,
    historyLimit,
    historyMoreUrl,
    user: req.user || null,
    authRequired: authRequired(),
    canManageSheets: canManageSheets(req.user),
    canShareSheet,
    sheetTemplates: TEMPLATES,
    todayVN: getTodayVN(),
    yesterdayVN: getYesterdayVN(),
    warning,
    loadError,
    monthWarning,
    hiddenMonth
  });
});

app.get('/stats', requireLogin, (req, res) => {
  const today = getTodayVN();
  res.render('stats', {
    title: 'Thống kê',
    user: req.user || null,
    todayVN: today,
    defaultMonth: currentMonthVN(today)
  });
});
};
