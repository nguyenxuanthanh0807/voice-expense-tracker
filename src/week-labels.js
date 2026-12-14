// =====================================================
// WEEK-LABELS — chia tháng thành 5 tuần (Thứ 2 → Chủ nhật)
//
// Quy ước:
//  - Tuần 1: mùng 1 → Chủ nhật đầu tiên. Nhãn bắt đầu từ Thứ 2 của tuần đó
//    (có thể là cuối tháng trước).
//  - Tuần 2..4: Thứ 2 → Chủ nhật, mỗi tuần 7 ngày.
//  - Tuần 5 (nếu có): Thứ 2 tiếp theo → hết tháng (gộp 1..11 ngày).
//  - Tháng chỉ có 4 tuần (vd 2/2027): tuần 5 trống, nhãn "DỰ PHÒNG".
//
// Hàm thuần, không I/O.
// =====================================================

const MAX_WEEK = 5;
const EMPTY_LABEL = 'DỰ PHÒNG';

const pad2 = n => String(n).padStart(2, '0');

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function dm(date) {
  return `${pad2(date.getUTCDate())}/${pad2(date.getUTCMonth() + 1)}`;
}

/**
 * Các tuần của tháng.
 * @returns {Array<{week:number,fromDay:number,toDay:number,label:string,
 *   start:{d:number,m:number,y:number}, end:{d:number,m:number,y:number}}>}
 */
function weekRanges(year, month, maxWeeks = MAX_WEEK) {
  if (!(year > 1900) || !(month >= 1 && month <= 12)) return [];
  const days = daysInMonth(year, month);
  const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = CN
  const firstSunday = firstDow === 0 ? 1 : 1 + (7 - firstDow);

  const out = [];
  let day = 1;
  for (let week = 1; week <= maxWeeks && day <= days; week++) {
    let to;
    if (week === 1) to = firstSunday;
    else if (week === maxWeeks) to = days;              // tuần cuối gộp tới hết tháng
    else to = Math.min(day + 6, days);

    // Thứ 2 của tuần chứa ngày bắt đầu (có thể thuộc tháng trước)
    const startDate = week === 1
      ? new Date(Date.UTC(year, month - 1, 1 - (firstDow === 0 ? 6 : firstDow - 1)))
      : new Date(Date.UTC(year, month - 1, day));
    const endDate = new Date(Date.UTC(year, month - 1, to));

    out.push({
      week,
      fromDay: day,
      toDay: to,
      label: `${dm(startDate)}-${dm(endDate)}`,
      start: { d: startDate.getUTCDate(), m: startDate.getUTCMonth() + 1, y: startDate.getUTCFullYear() },
      end: { d: endDate.getUTCDate(), m: endDate.getUTCMonth() + 1, y: endDate.getUTCFullYear() }
    });
    day = to + 1;
  }
  return out;
}

/** Ngày `day` thuộc tuần số mấy (1..5); 0 nếu không hợp lệ */
function weekOfDay(year, month, day, maxWeeks = MAX_WEEK) {
  const d = Number(day);
  if (!(d >= 1 && d <= 31)) return 0;
  const hit = weekRanges(year, month, maxWeeks).find(r => d >= r.fromDay && d <= r.toDay);
  return hit ? hit.week : 0;
}

/** Nhãn cho đủ `maxWeeks` bảng: tuần không có → "DỰ PHÒNG" */
function weekLabelsForMonth(year, month, maxWeeks = MAX_WEEK) {
  const ranges = weekRanges(year, month, maxWeeks);
  const out = [];
  for (let i = 0; i < maxWeeks; i++) {
    out.push(ranges[i] ? ranges[i].label : EMPTY_LABEL);
  }
  return out;
}

/** Dòng tiêu đề tuần (merged) phía trên bảng: "TUẦN 28/12-03/01" */
function weekSectionLabel(label) {
  if (!label) return '';
  return label === EMPTY_LABEL ? `TUẦN ${EMPTY_LABEL}` : `TUẦN ${label}`;
}

/**
 * Tìm dòng tiêu đề tuần phía trên bảng. Có bảng cách dòng tên bảng 1 dòng,
 * có bảng có thêm dòng trống (vd TUẦN 04) → tìm ngược tối đa 4 dòng.
 * @returns {number} chỉ số dòng 0-based hoặc -1
 */
function findWeekSectionRow(rows, headerRow) {
  for (let r = headerRow - 1; r >= Math.max(0, headerRow - 4); r--) {
    const s = String(((rows || [])[r] || [])[0] == null ? '' : ((rows || [])[r] || [])[0]).trim();
    if (/^(tuần|tuan)\b/i.test(s) || /dự phòng|du phong/i.test(s)) return r;
  }
  return -1;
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
  MAX_WEEK,
  EMPTY_LABEL,
  pad2,
  daysInMonth,
  weekRanges,
  weekOfDay,
  weekLabelsForMonth,
  weekSectionLabel,
  findWeekSectionRow,
  parseYearMonth
};
