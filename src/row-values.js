// =====================================================
// ROW-VALUES — dựng giá trị 1 dòng để ghi vào bảng
// Hàm thuần: không gọi Google API, không đụng file/mạng.
// =====================================================

const { withTime } = require('./time');

/** Format số → "50.000 đ" (kiểu VN) */
function formatVND(num) {
  if (!num && num !== 0) return '';
  return new Intl.NumberFormat('vi-VN').format(num) + ' đ';
}

/** Gộp nội dung chi tiêu + số tiền vào 1 chuỗi ghi chú */
function buildNoteText(note, category, amount) {
  const base = String(note || category || '').trim();
  const num = Number(amount) || 0;
  if (!num) return base;

  const money = formatVND(num);                          // "15.000 đ"
  const plain = String(num).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); // "15.000"
  if (base.includes(money) || base.includes(plain)) return base;
  return base ? `${base} — ${money}` : money;
}

/** Dựng mảng giá trị để ghi vào một bảng */
function buildRowValues(table, data) {
  const { date, note } = data;
  const amount = Number(data.amount) || 0;
  const row = [];
  const put = (i, v) => {
    while (row.length < i) row.push('');
    row[i] = v;
  };

  put(table.dateCol || 0, withTime(date));

  // Nhóm (nếu bảng có cột "Nhóm") — chọn trên app, ghi thẳng vào Sheet
  const category = String(data.category || '').trim();
  if (table.categoryCol >= 0 && category) put(table.categoryCol, category);

  // Ai Chi (nếu bảng có cột checkbox "Ai Chi") — chọn trên app, ghi thẳng vào Sheet
  const payer = String(data.payer || '').trim().toLowerCase();
  if (table.payerCol >= 0 && (payer === 'anh' || payer === 'em')) {
    put(table.payerCol, payer === 'anh');
  }

  // Mô tả chi tiêu (không kèm số tiền — số tiền nằm ở cột riêng)
  const desc = String(note || (table.categoryCol >= 0 ? '' : data.category) || '').trim();

  if (table.kind === 'expense') {
    if (table.amountCol >= 0) {
      // Có cột "Tiền chi" → ghi số tiền vào đó, mô tả vào Ghi chú/Nội dung
      put(table.amountCol, amount);
      put(table.noteCol, desc);
    } else if (table.hasEmCol !== table.hasAnhCol) {
      // Bảng chỉ có 1 cột chi phí (vd TIỀN CHI CỦA ANH) → ghi thẳng vào đó
      put(table.hasEmCol ? table.emCol : table.anhCol, amount);
      put(table.noteCol, desc);
    } else {
      // Không có cột tiền phù hợp → kèm số tiền vào mô tả để không mất dữ liệu
      put(table.noteCol, buildNoteText(note, data.category, amount));
    }
  } else {
    // income / fund / generic: ghi số tiền vào cột thứ 2
    put(1, amount);
    put(table.noteCol, desc);
  }

  while (row.length > 0 && row[row.length - 1] === '') row.pop();
  return row;
}

module.exports = { formatVND, buildNoteText, buildRowValues };
