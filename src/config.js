// =====================================================
// CONFIG — hằng số đọc từ biến môi trường (nạp 1 lần lúc khởi động)
// Chỉ chứa dữ liệu cấu hình, không có I/O.
// =====================================================

const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const SHEET_GID = parseInt(process.env.SHEET_GID || '1194278633', 10);
const TIME_ZONE = process.env.APP_TIMEZONE || 'Asia/Ho_Chi_Minh';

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
  SPREADSHEET_ID, SHEET_GID, TIME_ZONE,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, sameColor, isHighlightColor
};
