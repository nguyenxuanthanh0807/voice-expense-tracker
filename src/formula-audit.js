// =====================================================
// FORMULA-AUDIT — phát hiện công thức "trỏ xuống dòng dưới" (hàm thuần)
// =====================================================
'use strict';

// Tham chiếu 1 ô (không phải tên hàm, không phải phần của tên bảng)
const REF_RE = /(^|[^A-Za-z0-9_$])(\$?)([A-Z]{1,2})(\$?)(\d{1,5})(?![0-9A-Za-z_])/g;

/** Các tham chiếu trong công thức trỏ xuống dòng dưới ô chứa nó? */
function forwardRefs(formula, row1) {
  const s = String(formula || '');
  if (s.includes(':')) return [];      // có dải ô (SUM(A1:A5)) → bỏ qua
  if (s.includes('[')) return [];      // structured reference của Table
  const out = [];
  let m;
  REF_RE.lastIndex = 0;
  while ((m = REF_RE.exec(s)) !== null) {
    const refRow = Number(m[5]);
    if (refRow > row1) out.push(`${m[3]}${m[5]}`);
  }
  return out;
}

/**
 * Công thức trỏ xuống ở khu tổng hợp là cố ý (ô tổng / số dư nằm dưới ô
 * tham chiếu): cột J/K của tab tháng, hoặc tab TỔNG KẾT*.
 */
function isIntentionalForwardRef(sheetTitle, addr) {
  const title = String(sheetTitle || '').trim().toLowerCase();
  if (title.startsWith('tổng kết')) return true;
  const m = /^([A-Z]+)\d+$/.exec(String(addr || '').trim().toUpperCase());
  return !!(m && (m[1] === 'J' || m[1] === 'K'));
}

module.exports = { forwardRefs, isIntentionalForwardRef };
