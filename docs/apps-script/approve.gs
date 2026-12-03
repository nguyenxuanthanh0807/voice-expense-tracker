/**
 * =====================================================
 * TỰ ĐỘNG ĐIỀN SỐ TIỀN KHI PHÊ DUYỆT
 * =====================================================
 * Bảng có các cột:
 *   "Tiền chi"              → số tiền app ghi vào
 *   "Ghi chú" / "Nội dung"  → mô tả app ghi vào
 *   "Đã phê duyệt"          → bạn chọn Anh / Em
 *   "Chi phí (em trả)" / "Chi phí (anh trả)" → script điền tiền vào đây
 *
 * Khi chọn Anh/Em:
 *   1. Lấy số tiền ở cột "Tiền chi" (trống thì tách từ mô tả)
 *   2. Điền vào cột em trả / anh trả
 *   3. Xoá ô "Tiền chi" để không bị tính 2 lần
 *
 * CÀI: Extensions → Apps Script → dán toàn bộ → Ctrl+S
 * =====================================================
 */

/** Có dấu hiệu số âm? ("-50k", "âm 50 nghìn", "trừ 15.000") */
function isNegativeText(s) {
  return /(^|\s)[-−–]\s*\d/.test(s) || /(^|\s)(âm|trừ)(?=\s|$|\d)/.test(s);
}

/** Tách số tiền từ chuỗi. "Bánh -15.000" → -15000 */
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

/** Tìm dòng header phía trên (cùng cột) có chứa từ khoá */
function findHeaderRowWith(sheet, row, col, keyword) {
  const stop = Math.max(1, row - 60);
  for (let r = row - 1; r >= stop; r--) {
    const v = String(sheet.getRange(r, col).getValue() || '').toLowerCase();
    if (v.indexOf(keyword) !== -1) return r;
  }
  return 0;
}

/** Tìm cột trong dòng header có tiêu đề chứa 1 trong các từ khoá */
function findColInHeader(sheet, headerRow, keywords) {
  const list = Array.isArray(keywords) ? keywords : [keywords];
  for (let c = 1; c <= 15; c++) {
    const v = String(sheet.getRange(headerRow, c).getValue() || '').toLowerCase();
    for (let i = 0; i < list.length; i++) {
      if (v.indexOf(list[i]) !== -1) return c;
    }
  }
  return 0;
}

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

    const descCol = findColInHeader(sheet, headerRow, ['nội dung', 'ghi chú']);
    const emCol = findColInHeader(sheet, headerRow, ['em trả']);
    const anhCol = findColInHeader(sheet, headerRow, ['anh trả']);
    const chiCol = findColInHeader(sheet, headerRow, ['tiền chi']);

    if (!emCol && !anhCol) return;

    for (let row = firstRow; row <= lastRow; row++) {
      const val = String(sheet.getRange(row, col).getValue() || '').trim().toLowerCase();
      if (val !== 'em' && val !== 'anh') continue;

      const targetCol = val === 'em' ? emCol : anhCol;
      if (!targetCol) continue; // bảng không có cột cho người này

      // Lấy số tiền: ưu tiên cột "Tiền chi", sau đó tách từ mô tả
      let amount = 0;

      if (chiCol) {
        const raw = sheet.getRange(row, chiCol).getValue();
        if (typeof raw === 'number' && raw !== 0) {
          amount = raw;
        } else if (!isEmptyValue(raw)) {
          const parsed = parseAmountFromText(String(raw));
          if (parsed) amount = parsed;
        }
      }

      if (!amount && descCol) {
        amount = parseAmountFromText(String(sheet.getRange(row, descCol).getValue() || ''));
      }

      // Không tìm thấy ở đâu → lấy số đang nằm ở cột em/anh (trường hợp đổi người trả)
      if (!amount) {
        const emVal = emCol ? sheet.getRange(row, emCol).getValue() : '';
        const anhVal = anhCol ? sheet.getRange(row, anhCol).getValue() : '';
        if (typeof emVal === 'number' && emVal !== 0) amount = emVal;
        else if (typeof anhVal === 'number' && anhVal !== 0) amount = anhVal;
      }

      if (!amount) continue;

      const otherCol = val === 'em' ? anhCol : emCol;
      const targetVal = sheet.getRange(row, targetCol).getValue();
      const otherVal = otherCol ? sheet.getRange(row, otherCol).getValue() : '';

      const targetIsSame = !isEmptyValue(targetVal) && Number(targetVal) === amount;
      const otherIsSame = !isEmptyValue(otherVal) && Number(otherVal) === amount;

      // Ô đích đang có số khác → không ghi đè
      if (!isEmptyValue(targetVal) && !targetIsSame) continue;

      // Ô còn lại đang có số khác → không đụng
      if (!isEmptyValue(otherVal) && !otherIsSame) continue;

      if (!targetIsSame) sheet.getRange(row, targetCol).setValue(amount);
      if (otherIsSame && otherCol) sheet.getRange(row, otherCol).clearContent();
      if (chiCol) sheet.getRange(row, chiCol).clearContent(); // tránh tính 2 lần
    }
  } catch (err) {
    console.error('onEdit error: ' + err);
  }
}
