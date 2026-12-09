const test = require('node:test');
const assert = require('node:assert');
const Parser = require('../public/js/parser.js');

const fmt = d => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;

test('parseAmount — số + đơn vị', () => {
  assert.strictEqual(Parser.parseAmount('mì cay 50 nghìn'), 50000);
  assert.strictEqual(Parser.parseAmount('95k'), 95000);
  assert.strictEqual(Parser.parseAmount('2 triệu'), 2000000);
  assert.strictEqual(Parser.parseAmount('1tr5'), 1500000);
  assert.strictEqual(Parser.parseAmount('95.000'), 95000);
  assert.strictEqual(Parser.parseAmount('1.500.000'), 1500000);
});

test('parseAmount — số bằng chữ tiếng Việt', () => {
  assert.strictEqual(Parser.parseAmount('chín lăm k'), 95000);
  assert.strictEqual(Parser.parseAmount('sáu trăm năm mươi nghìn'), 650000);
  assert.strictEqual(Parser.parseAmount('hai triệu'), 2000000);
  assert.strictEqual(Parser.parseAmount('năm mươi lăm nghìn'), 55000);
});

test('parseAmount — "chục" (cách nói miền Nam)', () => {
  // Ngữ cảnh tiền: "hai chục" = 20.000 (giống "50" = 50.000)
  assert.strictEqual(Parser.parseAmount('hai chục'), 20000);
  assert.strictEqual(Parser.parseAmount('ba chục'), 30000);
  assert.strictEqual(Parser.parseAmount('chục'), 10000);
  assert.strictEqual(Parser.parseAmount('hai chục lăm'), 25000);
  assert.strictEqual(Parser.parseAmount('hai chục nghìn'), 20000);
  assert.strictEqual(Parser.parseAmount('ba chục nghìn'), 30000);
  assert.strictEqual(Parser.parseAmount('hai chục triệu'), 20000000);
  // số Ả Rập + chục
  assert.strictEqual(Parser.parseAmount('2 chục'), 20000);
  assert.strictEqual(Parser.parseAmount('2 chục nghìn'), 20000);
  // ASR/người dùng gõ sai dấu
  assert.strictEqual(Parser.parseAmount('hai chúc'), 20000);
  assert.strictEqual(Parser.parseAmount('hai chuc'), 20000);
  // Quy ước chung: số chữ nhỏ cũng coi là nghìn
  assert.strictEqual(Parser.parseAmount('năm mươi'), 50000);
  assert.strictEqual(Parser.parseAmount('hai trăm'), 200000);
});

test('parseAmount — không có số thì trả 0', () => {
  assert.strictEqual(Parser.parseAmount('mì cay'), 0);
  assert.strictEqual(Parser.parseAmount(''), 0);
});

test('parseAmount — số âm giữ dấu', () => {
  assert.strictEqual(Parser.parseAmount('-50k'), -50000);
  assert.strictEqual(Parser.parseAmount('-50.000'), -50000);
  assert.strictEqual(Parser.parseAmount('-1.500.000'), -1500000);
  assert.strictEqual(Parser.parseAmount('âm 50 nghìn'), -50000);
  assert.strictEqual(Parser.parseAmount('trừ 15.000'), -15000);
  assert.strictEqual(Parser.parseAmount('Bánh -15.000'), -15000);
});

test('parseAmount — số dương không bị ảnh hưởng', () => {
  assert.strictEqual(Parser.parseAmount('mì cay 50k'), 50000);
  assert.strictEqual(Parser.parseAmount('28-29/11'), 28000); // khoảng ngày, không phải âm
});

test('parse — số âm giữ nguyên trong kết quả', () => {
  const r = Parser.parse('hoàn tiền -50k');
  assert.strictEqual(r.amount, -50000);
});

test('parse — chi phí, người trả, danh mục', () => {
  const r = Parser.parse('mì cay 50 nghìn anh trả');
  assert.strictEqual(r.amount, 50000);
  assert.strictEqual(r.payer, 'anh');
  assert.strictEqual(r.category, 'Mì cay');
  assert.strictEqual(r.type, 'expense');
});

test('parse — câu có "chục"', () => {
  const r = Parser.parse('mì cay hai chục em trả');
  assert.strictEqual(r.amount, 20000);
  assert.strictEqual(r.payer, 'em');
  assert.strictEqual(r.category, 'Mì cay');
});

test('parse — em trả', () => {
  const r = Parser.parse('cơm tấm chín lăm k em trả');
  assert.strictEqual(r.amount, 95000);
  assert.strictEqual(r.payer, 'em');
  assert.strictEqual(r.category, 'Cơm tấm');
});

test('parse — thu nhập', () => {
  const r = Parser.parse('thu nhập hôm nay sáu trăm năm mươi nghìn');
  assert.strictEqual(r.amount, 650000);
  assert.strictEqual(r.type, 'income');
});

test('parse — ngày hôm qua', () => {
  const r = Parser.parse('bánh mì hai mươi nghìn hôm qua');
  const yesterday = new Date(Date.now() - 86400000);
  assert.strictEqual(r.date, fmt(yesterday));
});

test('parse — mặc định hôm nay', () => {
  const r = Parser.parse('đổ xăng hai trăm nghìn anh trả');
  assert.strictEqual(r.date, fmt(new Date()));
});

test('parse — danh mục không nhận ra thì để trống', () => {
  const r = Parser.parse('cái gì đó 20k');
  assert.strictEqual(r.category, '');
});

test('parse — ưu tiên ngày do server cấp (window.SERVER_DATES)', () => {
  global.window = { SERVER_DATES: { today: '31/12/2026', yesterday: '30/12/2026' } };
  try {
    assert.strictEqual(Parser.parse('mì cay 50k').date, '31/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k hôm qua').date, '30/12/2026');
    // ngày ghi rõ mà không có năm → lấy năm theo server
    assert.strictEqual(Parser.parse('mì cay 50k ngày 2/1').date, '2/1/2026');
  } finally {
    delete global.window;
  }
});

test('correctText — sửa lỗi nhận diện hay gặp', () => {
  assert.strictEqual(Parser.correctText('Sang 100.000'), 'xăng 100.000');
  assert.strictEqual(Parser.correctText('com tam 30k'), 'cơm tấm 30k');
  assert.strictEqual(Parser.correctText('an sang 20k'), 'ăn sáng 20k');
  assert.strictEqual(Parser.correctText('ca phe 25k'), 'cà phê 25k');
  assert.strictEqual(Parser.correctText('hu tiu 35k'), 'hủ tiếu 35k');
  // câu không có từ sai thì giữ nguyên
  assert.strictEqual(Parser.correctText('100.000'), '100.000');
  assert.strictEqual(Parser.correctText(''), '');
});

test('parse — tự sửa "Sang" thành danh mục Xăng', () => {
  const r = Parser.parse('Sang 100.000');
  assert.strictEqual(r.amount, 100000);
  assert.strictEqual(r.category, 'Xăng');
  assert.match(r.note, /xăng/);
});
