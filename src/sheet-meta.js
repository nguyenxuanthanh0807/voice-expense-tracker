// =====================================================
// SHEET-META — metadata tab Google Sheets (hàm thuần)
//
// Tab đang bị ẨN trong Google Sheets (properties.hidden = true) thì app
// coi như không tồn tại: không hiện trong ô chọn Sheet, không tự chọn,
// không ghi/xoá. Đây là module quyết định duy nhất luật đó.
// =====================================================

// gid trả về khi client gửi lên 1 tab đang ẩn → route không tìm thấy tab (400)
const HIDDEN_SHEET_GID = -1;

/** Tab có đang bị ẩn trong Google Sheets? */
function isHiddenSheet(sheet) {
  return !!(sheet && sheet.hidden);
}

/** Bỏ các tab đang ẩn khỏi danh sách metadata */
function visibleSheets(meta) {
  return (Array.isArray(meta) ? meta : []).filter(s => s && !isHiddenSheet(s));
}

/** Tìm tab theo gid, chỉ trong các tab đang hiện */
function findVisibleSheet(meta, gid) {
  const n = Number(gid);
  if (!Number.isFinite(n)) return null;
  return visibleSheets(meta).find(s => Number(s.sheetId) === n) || null;
}

/**
 * gid client gửi lên: giữ nguyên nếu tab đang hiện, trả HIDDEN_SHEET_GID nếu
 * tab đang ẩn (để route trả 400 thay vì ghi vào tab không nhìn thấy).
 * gid lạ (không có trong meta) giữ nguyên — route vẫn báo không tìm thấy.
 */
function visibleGid(raw, meta) {
  const n = Number(raw);
  if (!(n > 0)) return n;
  const hit = (Array.isArray(meta) ? meta : [])
    .find(s => s && Number(s.sheetId) === n);
  return isHiddenSheet(hit) ? HIDDEN_SHEET_GID : n;
}

/** response `spreadsheets.get` → metadata app dùng (có cờ hidden) */
function mapSheetMeta(data) {
  return ((data && data.sheets) || []).map(sh => {
    const p = (sh && sh.properties) || {};
    return {
      sheetId: p.sheetId,
      title: p.title,
      index: p.index,
      hidden: !!p.hidden,
      rowCount: (p.gridProperties && p.gridProperties.rowCount) || 0,
      protectedRanges: sh.protectedRanges || [],
      tables: sh.tables || []
    };
  });
}

module.exports = {
  HIDDEN_SHEET_GID,
  isHiddenSheet,
  visibleSheets,
  findVisibleSheet,
  visibleGid,
  mapSheetMeta
};
