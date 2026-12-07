// =====================================================
// TIME — ngày giờ theo múi giờ Việt Nam (Asia/Ho_Chi_Minh)
// Hàm thuần, không I/O. Mọi nơi phải dùng các hàm này,
// KHÔNG dùng new Date().toString() (sai múi giờ).
// =====================================================

const { TIME_ZONE } = require('./config');

/** Giờ hiện tại theo múi giờ VN: "14:35" */
function getTimeVN() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date());
}

/** Ngày theo múi giờ VN, lệch `offsetDays` ngày: "3/12/2026" */
function getDateVN(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric'
  }).formatToParts(new Date(Date.now() + (offsetDays || 0) * 86400000));
  const get = t => (parts.find(p => p.type === t) || {}).value || '';
  return `${Number(get('day'))}/${Number(get('month'))}/${get('year')}`;
}

/** Hôm nay theo múi giờ VN: "3/12/2026" */
function getTodayVN() {
  return getDateVN(0);
}

/** Hôm qua theo múi giờ VN: "2/12/2026" */
function getYesterdayVN() {
  return getDateVN(-1);
}

/** Ngày + giờ: "3/12/2026 14:35" */
function getNowVN() {
  return `${getTodayVN()} ${getTimeVN()}`;
}

/** Giờ hiện tại theo múi giờ VN: "14:35:07" */
function getTimeWithSecondsVN() {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).format(new Date());
}

/** "04/12/2026 10:36:12" theo múi giờ VN */
function getTimestampVN() {
  return `${getTodayVN()} ${getTimeWithSecondsVN()}`;
}

/** Mốc thời gian "giờ tường" VN (dùng để so sánh 2 chuỗi ngày giờ VN) */
function vnNowMs() {
  const [d, mo, y] = getTodayVN().split('/').map(Number);
  const [h, mi, se] = getTimeWithSecondsVN().split(':').map(Number);
  return Date.UTC(y, mo - 1, d, h, mi, se || 0);
}

/** Chuẩn hoá chuỗi ngày để ghép nhật ký: "04/12/2026 10:50:00" → "4/12/2026 10:50" */
function normalizeDateKey(v) {
  let s = String(v == null ? '' : v).toLowerCase().trim().replace(/\s+/g, ' ');
  s = s.replace(/^(\d{1,2}\/\d{1,2}\/\d{2,4})\s+(\d{1,2}:\d{2}):\d{2}$/, '$1 $2');
  s = s.replace(/^0?(\d{1,2})\/0?(\d{1,2})\/(\d{2,4})/,
    (m, d, mo, y) => `${Number(d)}/${Number(mo)}/${y}`);
  return s;
}

/** Thêm giờ (kèm giây) vào chuỗi ngày nếu chưa có */
function withTime(dateStr) {
  if (!dateStr) return getNowVN();
  if (/\d{1,2}:\d{2}/.test(dateStr)) return dateStr;
  return `${dateStr} ${getTimeWithSecondsVN()}`;
}

/** Serial number của Google Sheets → "3/12/2026 14:04" */
function serialToVN(serial) {
  const days = Math.floor(serial);
  const frac = serial - days;
  const base = new Date(Date.UTC(1899, 11, 30) + days * 86400000);
  let hh = Math.floor(frac * 24);
  let mm = Math.round((frac * 24 - hh) * 60);
  if (mm === 60) { mm = 0; hh = (hh + 1) % 24; }
  const p = n => String(n).padStart(2, '0');
  return `${base.getUTCDate()}/${base.getUTCMonth() + 1}/${base.getUTCFullYear()} ${p(hh)}:${p(mm)}`;
}

/** Định dạng hiển thị cho cột ngày */
const DATE_ONLY_FORMAT = { type: 'DATE', pattern: 'dd/mm/yyyy' };
const DATE_TIME_FORMAT = { type: 'DATE_TIME', pattern: 'dd/mm/yyyy hh:mm' };

/**
 * Chọn định dạng cho 1 ô ngày: có giờ thì hiện cả ngày + giờ.
 * value là giá trị thô (UNFORMATTED_VALUE) — số serial hoặc chuỗi.
 */
function pickDateFormat(value) {
  if (typeof value === 'number') {
    return value % 1 !== 0 ? DATE_TIME_FORMAT : DATE_ONLY_FORMAT;
  }
  const s = String(value == null ? '' : value);
  if (/\d{1,2}:\d{2}/.test(s)) return DATE_TIME_FORMAT;
  if (/\d{1,2}\s*[\/\-]\s*\d{1,2}\s*[\/\-]\s*\d{2,4}/.test(s)) return DATE_ONLY_FORMAT;
  return null;
}

module.exports = {
  getTimeVN, getDateVN, getTodayVN, getYesterdayVN,
  getNowVN, getTimeWithSecondsVN, getTimestampVN, vnNowMs, normalizeDateKey, withTime,
  serialToVN, DATE_ONLY_FORMAT, DATE_TIME_FORMAT, pickDateFormat
};
