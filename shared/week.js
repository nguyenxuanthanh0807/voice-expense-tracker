// =====================================================
// WEEK-LABELS — chia tháng thành các tuần Thứ 2 → Chủ nhật
// MODULE DÙNG CHUNG: server require('../shared/week'), browser window.WeekLabels
//
// Quy ước:
//  - Mỗi tuần bắt đầu Thứ 2, kết thúc Chủ nhật (7 ngày).
//  - Tuần 1 bắt đầu từ Thứ 2 của tuần chứa mùng 1 (có thể là cuối tháng trước).
//  - Dữ liệu trong tháng: tuần cuối chỉ chứa các ngày thuộc tháng đó; nhãn vẫn
//    kéo tới Chủ nhật (có thể sang đầu tháng sau) → nhãn tuần giao thoa có thể
//    trùng giữa 2 tab kề nhau, nhưng dữ liệu chỉ ghi theo tháng của NGÀY ghi.
//  - Tối đa 6 tuần/tháng (vd 5/2027, 8/2027); tháng 4 tuần (2/2027) → tuần 5
//    trở đi để trống, nhãn "DỰ PHÒNG".
//
// Hàm thuần, không I/O.
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WeekLabels = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const MAX_WEEK = 6;
  const EMPTY_LABEL = 'DỰ PHÒNG';

  // Mẫu chuỗi dùng chung cho scripts/, src/ và các hàm dưới đây
  const WEEK_TABLE_RE = /tổng chi tuần/i;
  const ANH_TABLE_RE = /tiền chi của anh/i;
  const INCOME_TABLE_RE = /tổng thu/i;
  const WEEK_HEADING_RE = /^(tuần|tuan)\b/i;
  const EMPTY_LABEL_RE = /dự phòng|du phong/i;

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
      const to = week === 1 ? firstSunday : Math.min(day + 6, days);

      // Thứ 2 của tuần chứa ngày bắt đầu (có thể thuộc tháng trước)
      const startDate = week === 1
        ? new Date(Date.UTC(year, month - 1, 1 - (firstDow === 0 ? 6 : firstDow - 1)))
        : new Date(Date.UTC(year, month - 1, day));
      // Chủ nhật của tuần (có thể sang đầu tháng sau)
      const endDate = new Date(startDate.getTime() + 6 * 86400000);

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

  /** Ngày `day` thuộc tuần số mấy (1..6); 0 nếu không hợp lệ */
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
      if (WEEK_HEADING_RE.test(s) || EMPTY_LABEL_RE.test(s)) return r;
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

  return {
    MAX_WEEK,
    EMPTY_LABEL,
    WEEK_TABLE_RE,
    ANH_TABLE_RE,
    INCOME_TABLE_RE,
    WEEK_HEADING_RE,
    EMPTY_LABEL_RE,
    pad2,
    daysInMonth,
    weekRanges,
    weekOfDay,
    weekLabelsForMonth,
    weekSectionLabel,
    findWeekSectionRow,
    parseYearMonth
  };
});
