// =====================================================
// INSIGHTS — gợi ý chi tiêu bằng RULE (hàm thuần, không I/O)
//
// AI không tính toán ở đây: mọi con số lấy từ summarizeMonth().
// Lớp AI (src/ai-advice.js) chỉ diễn giải lại các gợi ý này.
// =====================================================

const { formatVND } = require('./tables');
const { parseDateParts } = require('./stats');

const MAX_INSIGHTS = 5;
const LEVEL_ORDER = { warn: 0, info: 1, good: 2 };

function percent(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : 0;
}

/** Ghi chú có thể rất dài / nhiều dòng → cắt ngắn để hiển thị an toàn */
function shortNote(v) {
  return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, 80);
}

/**
 * @param {object} summary kết quả summarizeMonth() + `previous` (tuỳ chọn)
 * @param {object} opts { todayVN, nowMonth }
 * @returns {Array<{level:string, icon:string, title:string, text:string}>}
 */
function buildInsights(summary, opts = {}) {
  if (!summary) return [];

  if (!summary.count || !summary.total) {
    return [{
      level: 'info',
      icon: '🌱',
      title: 'Chưa có khoản chi',
      text: `${summary.monthLabel || 'Tháng này'} chưa có khoản chi nào. Thêm khoản đầu tiên để nhận gợi ý.`
    }];
  }

  const out = [];
  const total = summary.total;

  // 0) Ngân sách tháng (nếu có cấu hình)
  const budget = summary.budget;
  if (budget) {
    if (budget.status === 'over') {
      out.push({
        level: 'warn',
        icon: '🚨',
        title: 'Đã vượt ngân sách',
        text: `Đã chi ${formatVND(budget.spent)} / ${formatVND(budget.amount)} — ` +
          `vượt ${formatVND(Math.abs(budget.remaining))}.`
      });
    } else if (budget.percent >= 80) {
      let text = `Đã dùng ${budget.percent}% ngân sách, còn ${formatVND(budget.remaining)}`;
      if (budget.isCurrent && budget.daysLeft > 0) {
        text += ` cho ${budget.daysLeft} ngày ` +
          `(~${formatVND(Math.round(budget.remaining / budget.daysLeft))}/ngày)`;
      }
      out.push({ level: 'warn', icon: '⚠️', title: 'Sắp chạm ngân sách', text: text + '.' });
    } else if (budget.isCurrent && budget.projected > budget.amount) {
      out.push({
        level: 'warn',
        icon: '📈',
        title: 'Dự kiến vượt ngân sách',
        text: `Với nhịp ~${formatVND(budget.dailyAverage)}/ngày, dự kiến ` +
          `${formatVND(budget.projected)} — vượt ${formatVND(budget.projected - budget.amount)}.`
      });
    } else if (budget.isCurrent) {
      out.push({
        level: 'good',
        icon: '✅',
        title: 'Trong tầm ngân sách',
        text: `Đã dùng ${budget.percent}% ngân sách, còn ${formatVND(budget.remaining)}.`
      });
    }
  }

  // 1) So với tháng trước
  const prev = summary.previous;
  if (prev && prev.total > 0) {
    const diff = total - prev.total;
    const p = Math.round((diff / prev.total) * 100);
    if (Math.abs(p) >= 5) {
      out.push({
        level: p > 0 ? 'warn' : 'good',
        icon: p > 0 ? '📈' : '📉',
        title: p > 0 ? 'Chi tăng so với tháng trước' : 'Chi giảm so với tháng trước',
        text: `${summary.monthLabel}: ${formatVND(total)}, ` +
          `${p > 0 ? 'tăng' : 'giảm'} ${Math.abs(p)}% so với ${prev.monthLabel} (${formatVND(prev.total)}).`
      });
    }
  }

  // 2) Nội dung chiếm tỷ trọng lớn nhất
  const top = (summary.topNotes || [])[0];
  if (top && top.total > 0) {
    out.push({
      level: percent(top.total, total) >= 40 ? 'warn' : 'info',
      icon: '🏷️',
      title: 'Nội dung chi lớn nhất',
      text: `"${shortNote(top.note)}" chiếm ${percent(top.total, total)}% tổng chi ` +
        `(${formatVND(top.total)}, ${top.count} lần).`
    });
  }

  // 3) Tuần chi cao bất thường
  const weeks = (summary.byWeek || []).filter(w => w.total > 0);
  if (weeks.length >= 2) {
    const max = weeks.reduce((a, b) => (b.total > a.total ? b : a));
    const rest = weeks.filter(w => w.week !== max.week);
    const avg = rest.reduce((s, w) => s + w.total, 0) / rest.length;
    if (avg > 0 && max.total >= avg * 1.4) {
      out.push({
        level: 'warn',
        icon: '📅',
        title: `Tuần ${max.week} chi cao`,
        text: `${formatVND(max.total)}, cao hơn ${Math.round((max.total / avg - 1) * 100)}% ` +
          'so với trung bình các tuần còn lại.'
      });
    }
  }

  // 4) Khoản nhỏ lặp lại nhiều lần
  const frequent = (summary.topNotes || []).find(n => n.count >= 5);
  if (frequent) {
    out.push({
      level: 'info',
      icon: '🔁',
      title: 'Chi nhỏ lặp lại',
      text: `"${shortNote(frequent.note)}" xuất hiện ${frequent.count} lần, ` +
        `tổng ${formatVND(frequent.total)}.`
    });
  }

  // 5) Một khoản chi lớn so với cả tháng
  //    Bỏ qua nếu chính khoản đó đã là "nội dung lớn nhất" (tránh lặp ý).
  const topCoversMax = top && Math.abs(top.total - summary.max) < 0.5;
  if (!topCoversMax && summary.count > 1 && summary.max >= total * 0.25) {
    out.push({
      level: 'info',
      icon: '💸',
      title: 'Có khoản chi lớn',
      text: `Khoản lớn nhất ${formatVND(summary.max)} chiếm ${percent(summary.max, total)}% ` +
        'tổng chi tháng.'
    });
  }

  // 6) Chênh lệch Anh / Em
  const payer = summary.byPayer;
  if (payer && payer.anh > 0 && payer.em > 0) {
    const sum = payer.anh + payer.em;
    const diff = Math.abs(payer.anh - payer.em);
    if (sum > 0 && diff / sum >= 0.3) {
      out.push({
        level: 'info',
        icon: '⚖️',
        title: 'Chênh lệch người chi',
        text: `Anh ${formatVND(payer.anh)} · Em ${formatVND(payer.em)} — lệch ${formatVND(diff)}.`
      });
    }
  }

  // 7) Nhịp chi của tháng hiện tại
  if (opts.nowMonth && summary.month === opts.nowMonth) {
    const parts = parseDateParts(opts.todayVN || '');
    const day = parts ? parts.d : 0;
    if (day > 0 && summary.daysInMonth > 0) {
      const perDay = Math.round(total / day);
      out.push({
        level: 'info',
        icon: '⏱️',
        title: 'Nhịp chi tháng này',
        text: `${day} ngày đã chi ${formatVND(total)} (~${formatVND(perDay)}/ngày). ` +
          `Dự kiến cả tháng ~${formatVND(perDay * summary.daysInMonth)}.`
      });
    }
  }

  return out
    .sort((a, b) => (LEVEL_ORDER[a.level] ?? 9) - (LEVEL_ORDER[b.level] ?? 9))
    .slice(0, MAX_INSIGHTS);
}

module.exports = { buildInsights, shortNote, MAX_INSIGHTS };
