// =====================================================
// WEEK-LABELS — chia tháng thành các tuần Thứ 2 → Chủ nhật
// MODULE DÙNG CHUNG: server require('../shared/week'), browser window.WeekLabels
//
// Quy ước:
//  - Mỗi tuần bắt đầu Thứ 2, kết thúc Chủ nhật (7 ngày).
//  - Tuần thuộc THÁNG CỦA CHỦ NHẬT: tuần chứa mùng 1 của tháng nào thì là
//    tuần 1 của tháng đó (có thể bắt đầu từ cuối tháng trước). Vd 28/12-03/01
//    là tuần 1 tháng 1; 21/12-27/12 chốt tháng 12.
//  - Mỗi tháng có 4–5 tuần; tháng 4 tuần thì các bảng thừa để "DỰ PHÒNG".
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

  function validYMD(year, month, day) {
    const y = Number(year);
    const m = Number(month);
    const d = Number(day);
    if (!(y > 1900) || !(m >= 1 && m <= 12)) return null;
    if (!Number.isInteger(d) || d < 1 || d > daysInMonth(y, m)) return null;
    return { y, m, d };
  }

  /**
   * Ngày thuộc tháng/tuần nào: tuần tính theo tháng của Chủ nhật.
   * Vd 28/12/2026 → { year: 2027, month: 1, week: 1 }.
   * @returns {{year:number, month:number, week:number}|null}
   */
  function weekOwner(year, month, day) {
    const v = validYMD(year, month, day);
    if (!v) return null;
    const date = new Date(Date.UTC(v.y, v.m - 1, v.d));
    const dow = date.getUTCDay(); // 0 = CN
    const sunday = new Date(date.getTime() + (dow === 0 ? 0 : 7 - dow) * 86400000);
    const sundayDay = sunday.getUTCDate();
    return {
      year: sunday.getUTCFullYear(),
      month: sunday.getUTCMonth() + 1,
      week: Math.floor((sundayDay - 1) / 7) + 1
    };
  }

  /**
   * Năm cho ngày thiếu năm (vd gõ "28/12" trong tab THÁNG 1-2027):
   * chọn năm sao cho ngày đó thuộc đúng tháng/năm của tab (28/12 → 2026).
   * @returns {number|null} null nếu không có tab tháng hợp lệ
   */
  function inferYear(day, month, tabMonth) {
    const ty = Number(tabMonth && tabMonth.year);
    const tm = Number(tabMonth && tabMonth.month);
    if (!(ty > 1900) || !(tm >= 1 && tm <= 12)) return null;
    const v = validYMD(ty, month, day);
    if (!v) return null;
    for (const y of [ty, ty - 1, ty + 1]) {
      const o = weekOwner(y, v.m, v.d);
      if (o && o.year === ty && o.month === tm) return y;
    }
    return ty;
  }

  /** Năm cho ngày ghi: năm khách ghi, hoặc suy theo tab (28/12 trong tab tháng 1 → 2026) */
  function entryYear(day, month, explicitYear, tabMonth, fallbackYear) {
    if (explicitYear != null) return Number(explicitYear);
    if (tabMonth && Number(tabMonth.year) > 1900) {
      const y = inferYear(day, month, tabMonth);
      return y != null ? y : Number(tabMonth.year);
    }
    return Number(fallbackYear);
  }

  /** Ngày mặc định khi không nói ngày: hôm nay nếu tab là tháng hiện tại theo tuần, không thì cùng ngày trong tháng tab */
  function defaultEntryDate(tabMonth, today) {
    const t = { d: today.d, m: today.mo, y: today.y };
    if (!tabMonth || !(Number(tabMonth.year) > 1900)) return t;
    const owner = weekOwner(today.y, today.mo, today.d);
    if (owner && owner.month === Number(tabMonth.month) && owner.year === Number(tabMonth.year)) return t;
    return {
      d: Math.min(today.d, daysInMonth(Number(tabMonth.year), Number(tabMonth.month))),
      m: Number(tabMonth.month),
      y: Number(tabMonth.year)
    };
  }

  /**
   * Các tuần của tháng (chỉ các tuần có Chủ nhật trong tháng).
   * @returns {Array<{week:number,fromDay:number,toDay:number,label:string,
   *   start:{d:number,m:number,y:number}, end:{d:number,m:number,y:number}}>}
   */
  function weekRanges(year, month, maxWeeks = MAX_WEEK) {
    if (!(year > 1900) || !(month >= 1 && month <= 12)) return [];
    const days = daysInMonth(year, month);
    const firstDow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = CN
    const firstSunday = firstDow === 0 ? 1 : 1 + (7 - firstDow);

    const out = [];
    for (let week = 1; week <= maxWeeks; week++) {
      const sundayDay = firstSunday + 7 * (week - 1);
      if (sundayDay > days) break;
      const endDate = new Date(Date.UTC(year, month - 1, sundayDay));
      const startDate = new Date(endDate.getTime() - 6 * 86400000);

      out.push({
        week,
        fromDay: week === 1 ? 1 : sundayDay - 6,
        toDay: sundayDay,
        label: `${dm(startDate)}-${dm(endDate)}`,
        start: { d: startDate.getUTCDate(), m: startDate.getUTCMonth() + 1, y: startDate.getUTCFullYear() },
        end: { d: endDate.getUTCDate(), m: endDate.getUTCMonth() + 1, y: endDate.getUTCFullYear() }
      });
    }
    return out;
  }

  /** Ngày `day` thuộc tuần số mấy CỦA THÁNG (year, month); 0 nếu thuộc tháng khác/không hợp lệ */
  function weekOfDay(year, month, day, maxWeeks = MAX_WEEK) {
    const o = weekOwner(year, month, day);
    if (!o || o.year !== Number(year) || o.month !== Number(month)) return 0;
    return o.week <= maxWeeks ? o.week : 0;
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
    weekOwner,
    inferYear,
    entryYear,
    defaultEntryDate,
    weekRanges,
    weekOfDay,
    weekLabelsForMonth,
    weekSectionLabel,
    findWeekSectionRow,
    parseYearMonth
  };
});
