// =====================================================
// MONTH-PARSE — đọc tên tab tháng + ngày giờ (hàm thuần)
// Tách từ month-tab.js để giữ file ≤ 350 dòng.
// =====================================================

const { getTodayVN } = require('./time');
const { weekOwner, inferYear } = require('./week-labels');

/** Bỏ dấu tiếng Việt + lower case để so khớp tên tab */
function foldVN(v) {
  return String(v == null ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim()
    .replace(/\s+/g, ' ');
}

// "tháng 1", "thang 01", "tháng 1-2027", "tháng 1.2027"
// (Google Sheets KHÔNG cho dấu "/" trong tên tab)
const MONTH_TAB_RE = /^thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?$/;

/**
 * Tên tab → { month, year, plain } hoặc null nếu không phải tab tháng.
 * plain=true: tab kiểu cũ "THÁNG 12" (không có năm).
 */
function parseMonthTab(title) {
  const m = MONTH_TAB_RE.exec(foldVN(title));
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  const year = m[2] ? Number(m[2]) : null;
  return { month, year, plain: year == null };
}

/**
 * Tháng/năm của tab, kể cả tab copy/staging ("Bản sao của THÁNG 12").
 * Không có năm trong tên tab → year = null. Không phải tab tháng → null.
 */
function tabMonthOfTitle(title) {
  const m = /thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?/.exec(foldVN(title));
  if (!m) return null;
  const month = Number(m[1]);
  if (!(month >= 1 && month <= 12)) return null;
  return { month, year: m[2] ? Number(m[2]) : null };
}

/**
 * Chuỗi ngày giờ → { month, year } (year có thể null).
 * Hỗ trợ "1/1/2027 10:00", "1/1", "2027-01-01".
 */
function monthOfDate(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return null;

  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (iso) {
    const month = Number(iso[2]);
    return month >= 1 && month <= 12 ? { month, year: Number(iso[1]) } : null;
  }

  // "1/1/2027 10:00", "1/1 10:00", "1-2/1/2027"
  const m = /^(\d{1,2})\s*[/-]\s*(\d{1,2})(?:\s*[/-]\s*(\d{2,4}))?/.exec(s);
  if (!m) return null;
  const day = Number(m[1]);
  const month = Number(m[2]);
  if (!(month >= 1 && month <= 12) || day < 1 || day > 31) return null;
  let year = m[3] ? Number(m[3]) : null;
  if (year != null && year < 100) year += 2000;
  return { month, year };
}

/** "Tháng 1/2027" / "Tháng 12" */
function monthLabel(parts) {
  if (!parts) return '';
  return parts.year ? `Tháng ${parts.month}/${parts.year}` : `Tháng ${parts.month}`;
}

/** Tab a có mới hơn tab b không? (theo năm rồi tháng; plain coi như năm 0) */
function isNewer(a, b) {
  if (!a || !b) return false;
  const ay = a.year || 0;
  const by = b.year || 0;
  if (ay !== by) return ay > by;
  return a.month > b.month;
}

/**
 * "9/1/2027 10:00" → { d, m, y }
 * Thiếu năm → theo tháng của tab (tabMonth) nếu có: gõ "28/12" trong tab
 * THÁNG 1-2027 → 28/12/2026; không có tabMonth thì `fallbackYear` / năm hôm nay.
 */
function entryDateParts(v, fallbackYear, tabMonth) {
  const x = /^(\d{1,2})\s*[\/-]\s*(\d{1,2})(?:\s*[\/-]\s*(\d{2,4}))?/
    .exec(String(v == null ? '' : v).trim());
  if (!x) return null;
  const d = Number(x[1]);
  const m = Number(x[2]);
  let y = x[3] ? Number(x[3]) : null;
  if (y != null && y < 100) y += 2000;
  if (y == null) {
    const ty = Number(tabMonth && tabMonth.year);
    if (ty > 1900) {
      const inferred = inferYear(d, m, tabMonth);
      y = inferred != null ? inferred : ty;
    } else {
      const fy = Number(fallbackYear);
      if (fy > 1900) y = fy;
      else {
        const t = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(getTodayVN());
        y = t ? Number(t[3]) : null;
      }
    }
  }
  if (!(m >= 1 && m <= 12) || d < 1 || !y) return null;
  return { d, m, y };
}

/** Tháng sổ của ngày giờ (tuần chứa mùng 1 thuộc tháng đó); null nếu không đọc được */
function billingMonthOfDate(v, tabMonth) {
  const p = entryDateParts(v, tabMonth && tabMonth.year, tabMonth);
  if (!p) return null;
  const owner = weekOwner(p.y, p.m, p.d);
  return owner ? { month: owner.month, year: owner.year, week: owner.week } : null;
}

/**
 * "YYYY-MM" của tab (kể cả tên có tiền tố như "Bản sao của THÁNG 1-2027").
 * Tab không có năm (vd "THÁNG 12") → null.
 */
function monthKeyOfTitle(title, todayVN) {
  const today = monthOfDate(todayVN || getTodayVN());
  const pad = n => String(n).padStart(2, '0');
  const key = (year, month) =>
    month >= 1 && month <= 12 && year > 1900 ? `${year}-${pad(month)}` : null;

  const exact = parseMonthTab(title);
  if (exact) {
    const year = exact.year || (today && today.year);
    return key(year, exact.month);
  }

  // Tìm "THÁNG M[-.]YYYY" ở bất kỳ đâu (vd "Bản sao của THÁNG 1-2027")
  const m = /thang\s+(\d{1,2})(?:\s*[-.]\s*(\d{4}))?/.exec(foldVN(title));
  if (!m) return null;
  const year = m[2] ? Number(m[2]) : (today && today.year);
  return key(year, Number(m[1]));
}

module.exports = {
  MONTH_TAB_RE, foldVN, parseMonthTab, tabMonthOfTitle, monthOfDate, monthLabel,
  isNewer, entryDateParts, billingMonthOfDate, monthKeyOfTitle
};
