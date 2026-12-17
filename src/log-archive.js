// =====================================================
// LOG-ARCHIVE — lập kế hoạch archive NHẬT KÝ (hàm thuần, CHỈ ĐỌC)
// Giữ N dòng mới nhất, các dòng cũ hơn được copy sang tab lưu trữ rồi
// xoá GIÁ TRỊ ô (không xoá dòng).
// =====================================================
'use strict';

/**
 * @param {Array<Array>} rows Dữ liệu từ A2:K (không gồm dòng tiêu đề)
 * @param {number} keep Số dòng mới nhất cần giữ lại
 * @returns {{archiveRows: Array, keepRows: Array, clearRanges: string[], count: number}}
 */
function planLogArchive(rows, keep) {
  const list = Array.isArray(rows) ? rows : [];
  const nonEmpty = [];
  list.forEach((r, idx) => {
    if ((r || []).some(c => String(c == null ? '' : c).trim() !== '')) {
      nonEmpty.push({ index: idx, row: r });
    }
  });
  const k = Math.max(0, Number(keep) || 0);
  const cut = Math.max(0, nonEmpty.length - k);
  const archive = nonEmpty.slice(0, cut);
  const remain = nonEmpty.slice(cut);

  // Gộp các dòng cũ liên tiếp thành range để batchClear ít request
  const ranges = [];
  for (const it of archive) {
    const rowNum = it.index + 2;          // A2 = index 0
    const last = ranges[ranges.length - 1];
    if (last && last.end === rowNum - 1) last.end = rowNum;
    else ranges.push({ start: rowNum, end: rowNum });
  }
  return {
    archiveRows: archive.map(x => x.row),
    keepRows: remain.map(x => x.row),
    clearRanges: ranges.map(r => (r.start === r.end
      ? `A${r.start}:K${r.start}`
      : `A${r.start}:K${r.end}`)),
    count: archive.length
  };
}

module.exports = { planLogArchive };
