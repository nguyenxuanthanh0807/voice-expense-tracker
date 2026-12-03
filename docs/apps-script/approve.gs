/**
 * =====================================================
 * TỰ ĐỘNG ĐIỀN SỐ TIỀN KHI PHÊ DUYỆT
 * =====================================================
 * Khi bạn chọn "Em" hoặc "Anh" ở cột "Đã phê duyệt",
 * script sẽ đọc số tiền từ cột "Ghi chú" và ghi vào
 * cột "Chi phí (em trả)" hoặc "Chi phí (anh trả)".
 *
 * CÀI ĐẶT (1 lần):
 *   1. Mở Google Sheet → menu Tiện ích mở rộng (Extensions) → Apps Script
 *   2. Xoá code mẫu, dán toàn bộ file này vào
 *   3. Bấm Lưu (Ctrl+S), đặt tên "Phe duyet chi phi"
 *   4. Quay lại Sheet và thử: chọn Anh/Em ở cột Đã phê duyệt
 *
 * LƯU Ý:
 *   - Chỉ điền khi ô tiền đích đang trống (hoặc đang là "xx đ")
 *   - Không ghi đè số tiền bạn đã nhập tay
 *   - Nếu ghi chú không có số tiền thì bỏ qua
 * =====================================================
 */

/** Có dấu hiệu số âm không? ("-50k", "âm 50 nghìn", "trừ 15.000") */
function isNegativeText(s) {
  return /(^|\s)[-−–]\s*\d/.test(s) || /(^|\s)(âm|trừ)(?=\s|$|\d)/.test(s);
}

/** Tách số tiền từ chuỗi ghi chú. VD: "cơm 15k" → 15000, "Bánh -15.000" → -15000 */
function parseAmountFromText(text) {
  if (!text) return 0;
  const s = String(text).toLowerCase().replace(/\u00a0/g, ' ');
  const value = parsePositiveText(s);
  return isNegativeText(s) ? -value : value;
}

function parsePositiveText(s) {
  // "2tr5" = 2.500.000
  const short = s.match(/(\d+)\s*tr\s*(\d)/);
  if (short) {
    return Math.round((parseInt(short[1], 10) + parseInt(short[2], 10) / 10) * 1000000);
  }

  const re = /(\d{1,3}(?:[.,]\d{3})+|\d+)\s*(k|nghìn|ngàn|tr|triệu|đ|₫|vnd)?/gi;
  let m;
  let last = null;
  while ((m = re.exec(s)) !== null) last = m;
  if (!last) return 0;

  let num = last[1];
  const unit = (last[2] || '').toLowerCase();

  // vi_VN: dấu chấm là phân cách nghìn
  if (/[.,]\d{3}/.test(num)) num = num.replace(/[.,]/g, '');
  else num = num.replace(',', '.');

  let n = parseFloat(num);
  if (!isFinite(n)) return 0;

  if (unit === 'k' || unit === 'nghìn' || unit === 'ngàn') n *= 1000;
  else if (unit === 'tr' || unit === 'triệu') n *= 1000000;

  return Math.round(n);
}

/** Ô coi như trống: "", null, hoặc placeholder "xx đ" */
function isEmptyValue(v) {
  if (v === '' || v === null || v === undefined) return true;
  const s = String(v).trim().toLowerCase().replace(/[đ₫\s.]/g, '');
  return s === '' || /^x+$/.test(s);
}

/** Tìm dòng header phía trên bằng từ khoá trong cùng cột */
function findHeaderRowWith(sheet, row, col, keyword) {
  const stop = Math.max(1, row - 60);
  for (let r = row - 1; r >= stop; r--) {
    const v = String(sheet.getRange(r, col).getValue() || '').toLowerCase();
    if (v.indexOf(keyword) !== -1) return r;
  }
  return 0;
}

/** Tìm cột trong dòng header có tiêu đề chứa keyword */
function findColInHeader(sheet, headerRow, keyword) {
  for (let c = 1; c <= 12; c++) {
    const v = String(sheet.getRange(headerRow, c).getValue() || '').toLowerCase();
    if (v.indexOf(keyword) !== -1) return c;
  }
  return 0;
}

/**
 * Trigger chạy mỗi khi có người sửa Sheet.
 * e.range là vùng vừa sửa.
 */
function onEdit(e) {
  try {
    if (!e || !e.range) return;

    const range = e.range;
    const sheet = range.getSheet();
    const firstRow = range.getRow();
    const lastRow = firstRow + range.getNumRows() - 1;
    const col = range.getColumn();

    // Chỉ xử lý cột "Đã phê duyệt"
    const headerRow = findHeaderRowWith(sheet, firstRow, col, 'phê duyệt');
    if (!headerRow) return;

    const noteCol = findColInHeader(sheet, headerRow, 'ghi chú');
    const emCol = findColInHeader(sheet, headerRow, 'em trả');
    const anhCol = findColInHeader(sheet, headerRow, 'anh trả');
    if (!noteCol || (!emCol && !anhCol)) return;

    for (let row = firstRow; row <= lastRow; row++) {
      const val = String(sheet.getRange(row, col).getValue() || '').trim().toLowerCase();
      if (val !== 'em' && val !== 'anh') continue;

      const note = String(sheet.getRange(row, noteCol).getValue() || '');
      const amount = parseAmountFromText(note);
      if (!amount) continue;

      const targetCol = val === 'em' ? emCol : anhCol;
      if (!targetCol) continue; // bảng không có cột cho người này

      const otherCol = val === 'em' ? anhCol : emCol;

      const targetVal = sheet.getRange(row, targetCol).getValue();
      const otherVal = otherCol ? sheet.getRange(row, otherCol).getValue() : '';

      // Ô đích phải đang trống
      if (!isEmptyValue(targetVal)) continue;

      // Ô còn lại phải trống, hoặc đang chứa đúng số tiền này (do script điền trước đó)
      const otherIsSame = !isEmptyValue(otherVal) && Number(otherVal) === amount;
      if (!isEmptyValue(otherVal) && !otherIsSame) continue;

      sheet.getRange(row, targetCol).setValue(amount);
      if (otherIsSame && otherCol) sheet.getRange(row, otherCol).clearContent();
    }
  } catch (err) {
    // Không làm gián đoạn thao tác của người dùng
    console.error('onEdit error: ' + err);
  }
}
