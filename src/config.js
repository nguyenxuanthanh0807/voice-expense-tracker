// =====================================================
// CONFIG — hằng số đọc từ biến môi trường (nạp 1 lần lúc khởi động)
// Chỉ chứa dữ liệu cấu hình, không có I/O.
// =====================================================

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';
const PKG_VERSION = String(require('../package.json').version || '1.0.0').trim();

/** Chuỗi phiên bản hiển thị ở footer (vd "v1.22.0" hoặc "v1.22.0 · abc1234 · staging") */
function getAppVersionLabel(env = process.env) {
  const ver = String((env && env.APP_VERSION) || PKG_VERSION).replace(/^v/i, '').trim();
  const sha = String((env && env.VERCEL_GIT_COMMIT_SHA) || '').trim().slice(0, 7);
  const vEnv = String((env && env.VERCEL_ENV) || '').trim().toLowerCase();
  const parts = [`v${ver}`];
  if (sha) parts.push(sha);
  if (vEnv === 'preview') parts.push('staging');
  return parts.join(' · ');
}
const APP_VERSION = getAppVersionLabel();

// ---------- Môi trường + biến bắt buộc ----------
// Môi trường thật (Vercel) BẮT BUỘC có secret — không dùng giá trị đoán được.
// Local/dev: thiếu thì dùng giá trị tạm để chạy được.
const IS_PROD = process.env.NODE_ENV === 'production' || !!process.env.VERCEL;

function requireEnv(name, hint) {
  const v = String(process.env[name] || '').trim();
  if (v) return v;
  if (IS_PROD) {
    throw new Error(
      `Thiếu biến môi trường ${name}${hint ? ' (' + hint + ')' : ''}. ` +
      'Set trong Vercel → Settings → Environment Variables rồi deploy lại.'
    );
  }
  return '';
}

/**
 * gid tab dữ liệu — BẮT BUỘC.
 * Không có default: thiếu biến mà lặng lẽ dùng gid tab production sẽ khiến
 * Preview/staging ghi nhầm vào dữ liệu thật.
 */
const SHEET_GID = parseInt(requireEnv('SHEET_GID', 'gid tab dữ liệu'), 10);
if (!Number.isInteger(SHEET_GID) || SHEET_GID <= 0) {
  throw new Error(
    'SHEET_GID phải là gid số của tab dữ liệu (lấy từ URL: .../edit#gid=XXXX). ' +
    'Xem .env.example.'
  );
}

// Email admin (nhiều email cách nhau dấu phẩy)
const OWNER_EMAIL = (requireEnv('OWNER_EMAIL', 'email admin') || 'nguyenthuythanh9999@gmail.com').toLowerCase().trim();
const OWNER_EMAILS = OWNER_EMAIL.split(',').map(e => e.trim()).filter(Boolean);

// Tên các tab hệ thống (không phải bảng chi tiêu)
const USERS_SHEET = 'Người Dùng';
const LOG_SHEET = 'NHẬT KÝ';
const GOALS_SHEET = 'MỤC TIÊU';

// Tab CHỈ ĐỌC: tổng hợp / biểu mẫu / cấu hình — app không ghi chi tiêu vào.
// Thêm tab khác bằng env READONLY_SHEETS (cách nhau dấu phẩy).
const READONLY_SHEETS = ['TỔNG KẾT', 'Câu trả lời biểu mẫu 1', GOALS_SHEET]
  .concat(String(process.env.READONLY_SHEETS || '').split(','))
  .map(s => s.trim())
  .filter(Boolean);

/** Màu tô dòng vừa ghi (vàng nhạt #FFF3B0) */
const HIGHLIGHT_COLOR = { red: 1, green: 0.953, blue: 0.690 };

/**
 * Màu để BỎ tô (trắng).
 * Lưu ý: gửi `backgroundColor: {}` (object rỗng) thì Sheets hiểu là đen (0,0,0)
 * → dòng cũ bị bôi đen. Luôn gửi màu trắng cụ thể.
 */
const NO_FILL_COLOR = { red: 1, green: 1, blue: 1 };

/** So 2 màu có gần giống nhau không (API trả số thực) */
function sameColor(a, b, tol) {
  if (!a || !b) return false;
  const t = tol == null ? 0.03 : tol;
  return Math.abs((a.red || 0) - (b.red || 0)) <= t &&
    Math.abs((a.green || 0) - (b.green || 0)) <= t &&
    Math.abs((a.blue || 0) - (b.blue || 0)) <= t;
}

/** Ô có đang được tô màu highlight của app không */
function isHighlightColor(bg) {
  return sameColor(bg, HIGHLIGHT_COLOR);
}

module.exports = {
  SPREADSHEET_ID, SHEET_GID, TIME_ZONE, APP_VERSION, getAppVersionLabel,
  IS_PROD, requireEnv,
  OWNER_EMAIL, OWNER_EMAILS, USERS_SHEET, LOG_SHEET, GOALS_SHEET, READONLY_SHEETS,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, sameColor, isHighlightColor
};
