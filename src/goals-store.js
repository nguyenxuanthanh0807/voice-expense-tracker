// =====================================================
// GOALS-STORE — đọc/ghi tab "MỤC TIÊU" (Google Sheets)
//
// Chỉ dùng cho mục tiêu. Không đụng bảng chi tiêu / THÁNG 12.
// =====================================================

const { SPREADSHEET_ID, GOALS_SHEET } = require('./config');
const {
  getSpreadsheetMeta, invalidateMetaCache,
  readAllValues, invalidateValuesCache
} = require('./sheets-client');
const { normalizeCell } = require('./tables');
const { getNowVN, getTodayVN } = require('./time');
const { incomeColumn } = require('./stats');
const { summarizeTable } = require('./table-totals');
const { summarizeRangeMany, weeklyExpenseTables } = require('./stats-scope');
const { GOAL_HEADERS, parseGoalRow, formatDate, goalProgress, goalOverlapsMonth, shiftMonthParts, monthOf } = require('./goals');

const GOAL_NAME_HEADER = 'Tên mục tiêu';

/** Tạo tab MỤC TIÊU nếu chưa có (chỉ gọi khi admin lưu lần đầu) */
async function ensureGoalsSheet(sheets) {
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(GOALS_SHEET));
  if (found) return found.title;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests: [{ addSheet: { properties: { title: GOALS_SHEET } } }] }
  });
  invalidateMetaCache();

  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${GOALS_SHEET}'!A1:J1`,
    valueInputOption: 'RAW',
    requestBody: { values: [GOAL_HEADERS] }
  });
  return GOALS_SHEET;
}

/** Đọc tất cả mục tiêu (đã lọc dòng trống/không hợp lệ) */
async function readGoals(sheets, opts = {}) {
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(GOALS_SHEET));
  if (!found) return [];

  const rows = await readAllValues(sheets, GOALS_SHEET, opts);
  const out = [];
  for (let i = 1; i < rows.length; i++) {
    const goal = parseGoalRow(rows[i]);
    if (goal) out.push(goal);
  }
  return out;
}

/**
 * Lưu (thêm mới hoặc cập nhật theo id).
 * @returns {Promise<string>} id của mục tiêu
 */
async function saveGoal(sheets, input, email, gid) {
  await ensureGoalsSheet(sheets);
  const rows = await readAllValues(sheets, GOALS_SHEET, { fresh: true });

  // Tab cũ có header H = "Ghi chú": đổi một lần khi lưu (dùng lại dữ liệu vừa đọc).
  const header = rows[0] || [];
  if (header.length > 0 && normalizeCell(header[7]) !== normalizeCell(GOAL_NAME_HEADER)) {
    try {
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `'${GOALS_SHEET}'!H1`,
        valueInputOption: 'RAW',
        requestBody: { values: [[GOAL_NAME_HEADER]] }
      });
      invalidateValuesCache(GOALS_SHEET);
    } catch (e) {
      // Header cũ không được làm hỏng thao tác lưu mục tiêu.
      console.warn('Không đổi được header mục tiêu:', e.message);
    }
  }

  // ID có tiền tố gid để mục tiêu của tab staging/production không lẫn nhau.
  const prefix = gid ? `${gid}:` : '';
  const id = String(input.id || '').trim() ||
    `${prefix}g-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const values = [[
    id,
    input.type,
    input.month,
    formatDate(input.from),
    formatDate(input.to),
    input.amount,
    input.category || '',
    input.note || '',
    getNowVN(),
    email || ''
  ]];

  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String((rows[i] || [])[0] || '').trim() === id) {
      rowIndex = i;
      break;
    }
  }

  if (rowIndex >= 0) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${GOALS_SHEET}'!A${rowIndex + 1}:J${rowIndex + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values }
    });
  } else {
    // Không dùng values.append: nếu tab có dòng trống giữa header và dữ liệu,
    // Google Sheets có thể ghi lệch sang cột I–R (lỗi đã gặp trên production).
    // Tái dùng dòng trống đầu tiên (A–J) để tab không phình sau khi xoá mềm.
    let targetRow = -1;
    for (let i = 1; i < rows.length; i++) {
      const r = rows[i] || [];
      if (r.slice(0, 10).every(v => String(v == null ? '' : v).trim() === '')) {
        targetRow = i + 1;
        break;
      }
    }
    if (targetRow < 0) targetRow = Math.max(2, rows.length + 1);
    await sheets.spreadsheets.values.update({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${GOALS_SHEET}'!A${targetRow}:J${targetRow}`,
      valueInputOption: 'RAW',
      requestBody: { values }
    });
  }

  invalidateValuesCache(GOALS_SHEET);
  return id;
}

/** Xoá mềm: clear A–J (kể cả ID), giữ dòng để có thể tái dùng; không xoá dòng */
async function deleteGoal(sheets, id) {
  const meta = await getSpreadsheetMeta(sheets);
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(GOALS_SHEET));
  if (!found) return false;

  const rows = await readAllValues(sheets, GOALS_SHEET, { fresh: true });
  let rowIndex = -1;
  for (let i = 1; i < rows.length; i++) {
    if (String((rows[i] || [])[0] || '').trim() === id) {
      rowIndex = i;
      break;
    }
  }
  if (rowIndex < 0) return false;

  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { ranges: [`'${GOALS_SHEET}'!A${rowIndex + 1}:J${rowIndex + 1}`] }
  });

  invalidateValuesCache(GOALS_SHEET);
  return true;
}

/** "YYYY-MM" → số tháng tuyệt đối (để tính chênh lệch) */
function monthIndex(month) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(month || '').trim());
  return m ? Number(m[1]) * 12 + (Number(m[2]) - 1) : null;
}

/** Khoá so trùng: loại + kỳ + số tiền + nhóm + tên */
function goalCopyKey(g) {
  return [
    g.type,
    formatDate(g.from),
    formatDate(g.to),
    String(Number(g.amount) || 0),
    normalizeCell(g.category),
    normalizeCell(g.note)
  ].join('|');
}

/**
 * Chọn mục tiêu nguồn/đích để copy.
 * - Đích: chỉ mục tiêu của tab hiện tại (prefix gid).
 * - Nguồn: ưu tiên cùng tab; nếu tab mới (chưa có mục tiêu tháng trước)
 *   thì lấy mục tiêu tháng trước từ tab khác — phục vụ đổi tháng.
 */
function pickGoalsToCopy(all, { month, fromMonth, prefix }) {
  const list = all || [];
  const inScope = g => !prefix || String(g.id || '').startsWith(prefix);
  const target = list.filter(g => inScope(g) && goalOverlapsMonth(g, month));
  const sameTab = list.filter(g => inScope(g) && goalOverlapsMonth(g, fromMonth));
  const source = sameTab.length > 0
    ? sameTab
    : list.filter(g => goalOverlapsMonth(g, fromMonth));
  return { source, target };
}

/**
 * Copy mục tiêu từ tháng `fromMonth` sang `month`.
 * - Giữ loại, số tiền, nhóm, tên.
 * - Dời kỳ theo số tháng chênh lệch, kẹp ngày theo cuối tháng.
 * - Bỏ qua mục tiêu đã có kỳ/số tiền/tên y hệt.
 */
async function copyGoalsFromMonth(sheets, { month, fromMonth, email, gid }) {
  const prefix = gid ? `${gid}:` : '';
  const all = await readGoals(sheets, { fresh: true });
  const { source, target } = pickGoalsToCopy(all, { month, fromMonth, prefix });
  if (source.length === 0) return { copied: 0, skipped: 0 };

  const seen = new Set(target.map(goalCopyKey));
  const targetIdx = monthIndex(month);
  let copied = 0;
  let skipped = 0;

  for (const g of source) {
    const baseIdx = monthIndex(g.month) != null ? monthIndex(g.month) : monthIndex(fromMonth);
    const delta = targetIdx != null && baseIdx != null ? targetIdx - baseIdx : 0;
    const from = shiftMonthParts(g.from, delta);
    const to = shiftMonthParts(g.to, delta);
    if (!from || !to) { skipped++; continue; }

    const copy = { ...g, from, to, month: monthOf(from) };
    const key = goalCopyKey(copy);
    if (seen.has(key)) { skipped++; continue; }

    await saveGoal(sheets, {
      type: g.type,
      month: copy.month,
      from,
      to,
      amount: g.amount,
      category: g.category,
      note: g.note
    }, email, gid);
    seen.add(key);
    copied++;
  }

  return { copied, skipped };
}

/**
 * Tổng thu nhập của CẢ bảng (cột "Thu nhập (thực tế)").
 * Không lọc theo ngày: bảng thu nhập nằm trong tab tháng, các dòng có thể
 * ghi ngày của tuần trước (vd 21-22/11) nhưng vẫn là thu của kỳ này.
 */
function incomeTotal(rows, incomeTable) {
  if (!incomeTable) return 0;
  const col = incomeColumn(incomeTable);
  if (col < 0) return 0;
  const sums = summarizeTable(rows, incomeTable).sums;
  return Number(sums[col]) || 0;
}

/**
 * Mục tiêu của 1 tháng + tiến độ (dùng cho GET /api/stats).
 * @param {object} sheets
 * @param {Array} rows dữ liệu tab đang xem
 * @param {object} table bảng chi phí đang xem
 * @param {Array} tables tất cả bảng trong tab
 * @param {string} month "YYYY-MM"
 */
async function goalsForMonth(sheets, rows, tables, month, gid) {
  const incomeTable = (tables || []).find(t => t.kind === 'income');
  const weekly = weeklyExpenseTables(tables);
  const expenseTables = weekly.length > 0
    ? weekly
    : (tables || []).filter(t => t.kind === 'expense');
  const prefix = gid ? `${gid}:` : '';

  let monthGoals = [];
  try {
    monthGoals = (await readGoals(sheets)).filter(g =>
      goalOverlapsMonth(g, month) && (!prefix || g.id.startsWith(prefix)));
  } catch (e) {
    // Tab mục tiêu lỗi không được làm hỏng cả trang thống kê.
    console.warn('Không đọc được mục tiêu:', e.message);
    return [];
  }

  // Thu nhập tính 1 lần cho cả tháng: tổng CẢ bảng thu nhập
  const income = incomeTotal(rows, incomeTable);
  const today = getTodayVN();

  return monthGoals.map((goal) => {
    const exp = summarizeRangeMany(rows, expenseTables, goal.from, goal.to);
    return goalProgress(goal, {
      expense: exp.total,
      income,
      notes: exp.notes,
      hasIncome: !!incomeTable,
      today
    });
  });
}

module.exports = {
  ensureGoalsSheet, readGoals, saveGoal, deleteGoal,
  pickGoalsToCopy, copyGoalsFromMonth, goalsForMonth
};
