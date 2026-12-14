// =====================================================
// WEEK-LABELS — nhãn "TUẦN DD-DD/MM" cho bảng tuần
//
// Quy ước hiện có (THÁNG 12): TUẦN 02 = cuối tuần đầu tiên của tháng,
// TUẦN 03 = cuối tuần thứ 2, TUẦN 04 = cuối tuần thứ 3.
// TUẦN 01 giữ tiêu đề "NGÀY".
//
// Hàm thuần, không I/O.
// =====================================================

const pad2 = n => String(n).padStart(2, '0');

/**
 * Các cặp Thứ Bảy - Chủ Nhật đầu tiên của tháng.
 * @param {number} year
 * @param {number} month 1..12
 * @param {number} count
 * @returns {Array<{start:number,end:number}>}
 */
function weekendPairs(year, month, count = 3) {
  if (!(year > 1900) || !(month >= 1 && month <= 12)) return [];
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const out = [];
  for (let day = 1; day <= daysInMonth && out.length < count; day++) {
    const dow = new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 6 = Thứ Bảy
    if (dow !== 6) continue;
    out.push({ start: day, end: Math.min(day + 1, daysInMonth) });
  }
  return out;
}

/** "TUẦN 02-03/01" */
function weekLabel(pair, month) {
  if (!pair) return '';
  return `TUẦN ${pad2(pair.start)}-${pad2(pair.end)}/${pad2(month)}`;
}

/** Nhãn cho TUẦN 02, 03, 04 của tháng */
function weekLabelsForMonth(year, month, count = 3) {
  return weekendPairs(year, month, count).map(p => weekLabel(p, month));
}

/** "2027-01" → { year, month } | null */
function parseYearMonth(v) {
  const m = /^(\d{4})-(\d{1,2})$/.exec(String(v == null ? '' : v).trim());
  if (!m) return null;
  const year = Number(m[1]);
  const month = Number(m[2]);
  return month >= 1 && month <= 12 ? { year, month } : null;
}

module.exports = {
  pad2, weekendPairs, weekLabel, weekLabelsForMonth, parseYearMonth
};
