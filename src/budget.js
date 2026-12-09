// =====================================================
// BUDGET — ngân sách tháng + cảnh báo (hàm THUẦN, chỉ đọc)
//
// Nguồn ngân sách: env MONTHLY_BUDGET (VND).
// Không ghi/đổi gì trên Sheet.
// =====================================================

const { parseDateParts } = require('./stats');

/** Đọc số tiền từ env: "3000000" | "3.000.000" | "3.000.000 đ" */
function toAmount(v) {
  if (v == null || v === '') return 0;
  const n = Number(String(v).replace(/[^\d-]/g, ''));
  return Number.isFinite(n) && n > 0 ? Math.round(n) : 0;
}

/** Ngân sách tháng đang cấu hình (0 = chưa đặt) */
function monthlyBudget() {
  return toAmount(process.env.MONTHLY_BUDGET);
}

/**
 * Tính trạng thái ngân sách cho 1 tháng.
 * @param {object} summary kết quả summarizeMonth()
 * @param {number|string} amount ngân sách (VND)
 * @param {object} opts { todayVN, nowMonth }
 * @returns {object|null} null nếu chưa đặt ngân sách
 */
function budgetStatus(summary, amount, opts = {}) {
  const budget = toAmount(amount);
  if (!summary || budget <= 0) return null;

  const spent = Number(summary.total) || 0;
  const remaining = budget - spent;
  const percent = Math.round((spent / budget) * 100);
  const daysInMonth = Number(summary.daysInMonth) || 0;
  const isCurrent = !!opts.nowMonth && summary.month === opts.nowMonth;

  let day = daysInMonth;
  if (isCurrent) {
    const p = parseDateParts(opts.todayVN || '');
    if (p && p.d > 0) day = Math.min(p.d, daysInMonth);
  }

  const daysLeft = isCurrent ? Math.max(0, daysInMonth - day) : 0;
  const dailyAverage = day > 0 ? Math.round(spent / day) : 0;
  const projected = isCurrent && day > 0 ? dailyAverage * daysInMonth : spent;
  const status = spent > budget ? 'over' : percent >= 80 ? 'warn' : 'ok';

  return {
    amount: budget,
    spent,
    remaining,
    percent,
    daysInMonth,
    daysLeft,
    dailyAverage,
    projected,
    status,
    isCurrent
  };
}

module.exports = { toAmount, monthlyBudget, budgetStatus };
