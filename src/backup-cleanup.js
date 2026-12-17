// =====================================================
// BACKUP-CLEANUP — chọn tab backup cũ cần dọn (hàm thuần, CHỈ ĐỌC)
// =====================================================
'use strict';

/** Các tab bắt đầu bằng "TỔNG KẾT BACKUP" */
function isBackupTitle(title) {
  return String(title || '').trim().toUpperCase().startsWith('TỔNG KẾT BACKUP');
}

/**
 * Giữ `keep` tab backup mới nhất (theo timestamp trong tên, fallback thứ tự
 * trong danh sách), trả các tab cũ hơn cần xoá.
 * @param {Array<{title:string, sheetId:number}>} sheets
 * @param {number} keep
 */
function selectOldBackups(sheets, keep) {
  const list = (Array.isArray(sheets) ? sheets : [])
    .filter(s => s && isBackupTitle(s.title));
  const k = Math.max(0, Number(keep) || 0);
  if (list.length <= k) return [];
  const sorted = list.slice().sort((a, b) => {
    const ta = /(\d{4}-\d{2}-\d{2}-\d{4})/.exec(a.title || '');
    const tb = /(\d{4}-\d{2}-\d{2}-\d{4})/.exec(b.title || '');
    if (ta && tb) return String(ta[1]).localeCompare(String(tb[1]));
    return String(a.title).localeCompare(String(b.title));
  });
  return sorted.slice(0, sorted.length - k);
}

module.exports = { isBackupTitle, selectOldBackups };
