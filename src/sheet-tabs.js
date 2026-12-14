// =====================================================
// SHEET-TABS — phân loại tab: hệ thống / chỉ đọc
// Hàm thuần, không I/O. App KHÔNG ghi chi tiêu vào các tab này.
// =====================================================

const { USERS_SHEET, LOG_SHEET, READONLY_SHEETS } = require('./config');

function normalizeTab(v) {
  return (v == null ? '' : String(v)).toLowerCase().trim();
}

/** Tab backup do npm run backup:tab tạo (TỔNG KẾT BACKUP …) */
function isBackupSheet(title) {
  return normalizeTab(title).startsWith('tổng kết backup');
}

/** Tab hệ thống (quản lý người dùng / nhật ký) — không phải bảng chi tiêu */
function isSystemSheet(title) {
  const t = normalizeTab(title);
  return t === normalizeTab(USERS_SHEET) || t === normalizeTab(LOG_SHEET);
}

/**
 * Tab CHỈ ĐỌC: hệ thống + tổng hợp + biểu mẫu.
 * Chặn ghi để không chèn dòng làm hỏng công thức tổng hợp.
 */
function isReadOnlySheet(title) {
  if (isSystemSheet(title)) return true;
  const t = normalizeTab(title);
  return !!t && (t.startsWith('câu trả lời biểu mẫu') ||
    t.startsWith('tổng kết') ||
    READONLY_SHEETS.some(name => normalizeTab(name) === t));
}

module.exports = { isSystemSheet, isReadOnlySheet, isBackupSheet };
