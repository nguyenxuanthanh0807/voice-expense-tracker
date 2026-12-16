// =====================================================
// MONTHLY-PROFIT — Thu – Chi – Lời/Lỗ của 1 tháng
//
// Hàm THUẦN, chỉ đọc. Không ghi gì vào Sheet.
// - Chi: cộng các bảng TỔNG CHI TUẦN, lọc theo ngày trong tháng.
// - Thu: tổng CẢ bảng thu nhập (cột "Thu nhập (thực tế)"),
//   giống quy ước của Mục tiêu (docs/GOALS.md).
// =====================================================

const { incomeColumn } = require('./stats');
const { summarizeTable } = require('./table-totals');
const { summarizeMonthMany, weeklyExpenseTables } = require('./stats-scope');

/** Bảng thu nhập trong tab (TỔNG THU CHẠY SHIP...) hoặc null */
function findIncomeTable(tables) {
  return (tables || []).find(t => t && t.kind === 'income') || null;
}

/** Tổng cột "Thu nhập (thực tế)" của cả bảng thu nhập */
function incomeTotalOf(rows, incomeTable) {
  if (!incomeTable) return 0;
  const col = incomeColumn(incomeTable);
  if (col < 0) return 0;
  const sums = summarizeTable(rows, incomeTable).sums;
  return Number(sums[col]) || 0;
}

/**
 * @param {Array}  rows   toàn bộ values của tab
 * @param {Array}  tables các bảng do detectTables() trả về
 * @param {string} month  "YYYY-MM"
 * @returns {{
 *   income:number, expense:number, profit:number,
 *   status:'profit'|'loss'|'even'|'unknown', hasIncome:boolean
 * }}
 */
function monthlyProfit(rows, tables, month) {
  const list = tables || [];
  const weekly = weeklyExpenseTables(list);
  const expenseTables = weekly.length > 0
    ? weekly
    : list.filter(t => t && t.kind === 'expense');
  const expenseSummary = expenseTables.length > 0
    ? summarizeMonthMany(rows, expenseTables, month)
    : null;
  const expense = expenseSummary ? expenseSummary.total : 0;

  const incomeTable = findIncomeTable(list);
  const hasIncome = !!incomeTable && incomeColumn(incomeTable) >= 0;
  const income = hasIncome ? incomeTotalOf(rows, incomeTable) : 0;
  const profit = income - expense;
  const status = !hasIncome
    ? 'unknown'
    : (profit > 0 ? 'profit' : profit < 0 ? 'loss' : 'even');

  return { income, expense, profit, status, hasIncome };
}

module.exports = { findIncomeTable, incomeTotalOf, monthlyProfit };
