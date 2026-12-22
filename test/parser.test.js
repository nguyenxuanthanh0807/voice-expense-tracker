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

test('parseAmount — tiền lóng: xị, củ, trẹo, lít', () => {
  assert.strictEqual(Parser.parseAmount('một xị'), 100000);
  assert.strictEqual(Parser.parseAmount('hai xị'), 200000);
  assert.strictEqual(Parser.parseAmount('xị rưỡi'), 150000);
  assert.strictEqual(Parser.parseAmount('nửa xị'), 50000);
  assert.strictEqual(Parser.parseAmount('một củ'), 1000000);
  assert.strictEqual(Parser.parseAmount('hai củ'), 2000000);
  assert.strictEqual(Parser.parseAmount('một củ hai'), 1200000);
  assert.strictEqual(Parser.parseAmount('một trẹo'), 1000000);
  assert.strictEqual(Parser.parseAmount('hai trẹo'), 2000000);
  assert.strictEqual(Parser.parseAmount('một lít'), 100000);
  assert.strictEqual(Parser.parseAmount('hai lít'), 200000);
  assert.strictEqual(Parser.parseAmount('một lít rưỡi'), 150000);
  // nghĩa đen: không map thành tiền
  assert.notStrictEqual(Parser.parseAmount('một lít xăng'), 100000);
  assert.notStrictEqual(Parser.parseAmount('một củ cà rốt'), 1000000);
  assert.notStrictEqual(Parser.parseAmount('trẹo chân'), 1000000);
});

test('parseAmount — rưỡi / nửa', () => {
  assert.strictEqual(Parser.parseAmount('một triệu rưỡi'), 1500000);
  assert.strictEqual(Parser.parseAmount('hai trăm rưỡi'), 250000);
  assert.strictEqual(Parser.parseAmount('một trăm rưỡi'), 150000);
  assert.strictEqual(Parser.parseAmount('một nghìn rưỡi'), 1500);
  assert.strictEqual(Parser.parseAmount('một chục rưỡi'), 15000);
  assert.strictEqual(Parser.parseAmount('nửa triệu'), 500000);
  assert.strictEqual(Parser.parseAmount('nửa trăm'), 50000);
  assert.strictEqual(Parser.parseAmount('nửa tỷ'), 500000000);
});

test('parseAmount — số rút gọn kiểu nói', () => {
  assert.strictEqual(Parser.parseAmount('một trăm hai'), 120000);
  assert.strictEqual(Parser.parseAmount('hai trăm năm'), 250000);
  assert.strictEqual(Parser.parseAmount('một trăm hai nghìn'), 120000);
  assert.strictEqual(Parser.parseAmount('một triệu hai'), 1200000);
  assert.strictEqual(Parser.parseAmount('ba triệu năm'), 3500000);
  assert.strictEqual(Parser.parseAmount('một triệu hai trăm'), 1200000);
  assert.strictEqual(Parser.parseAmount('một nghìn hai'), 1200);
  // không phá số rõ ràng
  assert.strictEqual(Parser.parseAmount('một trăm lẻ hai'), 102000);
  assert.strictEqual(Parser.parseAmount('một trăm linh hai'), 102000);
  assert.strictEqual(Parser.parseAmount('một trăm hai mươi'), 120000);
});

test('parseAmount — miền Nam: trăm mốt / tư / lăm', () => {
  assert.strictEqual(Parser.parseAmount('một trăm mốt'), 110000);
  assert.strictEqual(Parser.parseAmount('một trăm tư'), 140000);
  assert.strictEqual(Parser.parseAmount('một trăm lăm'), 150000);
  // miền Bắc vẫn đọc đúng
  assert.strictEqual(Parser.parseAmount('một trăm linh một'), 101000);
  assert.strictEqual(Parser.parseAmount('một trăm linh tư'), 104000);
  assert.strictEqual(Parser.parseAmount('một trăm linh năm'), 105000);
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
  assert.strictEqual(r.typeSource, 'keyword');
});

test('parse — câu không có từ khoá thu nhập thì chỉ là mặc định (không đổi bảng)', () => {
  for (const t of ['AHA 830k', 'Aha 830 ca']) {
    const r = Parser.parse(t);
    assert.strictEqual(r.amount, 830000);
    assert.strictEqual(r.type, 'expense');
    assert.strictEqual(r.typeSource, 'default');
  }
});

test('parse — "Tết" trong ghi chú giữ nguyên (không tự đổi thành test)', () => {
  const r = Parser.parse('Tết 50 nghìn');
  assert.strictEqual(r.note, 'Tết 50 nghìn');
  assert.strictEqual(r.amount, 50000);
});

test('parse — ngày hôm qua', () => {
  global.window = { SERVER_DATES: { today: '31/12/2026', yesterday: '30/12/2026' } };
  try {
    const r = Parser.parse('bánh mì hai mươi nghìn hôm qua');
    assert.strictEqual(r.date, '30/12/2026');
  } finally {
    delete global.window;
  }
});

test('parse — mặc định hôm nay', () => {
  const r = Parser.parse('đổ xăng hai trăm nghìn anh trả');
  assert.strictEqual(r.date, fmt(new Date()));
});

test('parse — ngày vùng miền', () => {
  global.window = { SERVER_DATES: { today: '31/12/2026', yesterday: '30/12/2026' } };
  try {
    assert.strictEqual(Parser.parse('mì cay 50k bữa qua').date, '30/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k hôm kia').date, '29/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k bữa nay').date, '31/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k sáng nay').date, '31/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k ngày mốt').date, '2/1/2027');
  } finally {
    delete global.window;
  }
});

test('parse — câu tiền lóng miền Nam', () => {
  const r = Parser.parse('cà phê hai xị');
  assert.strictEqual(r.amount, 200000);
  assert.strictEqual(r.category, 'Cà phê');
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

test('parse — tab tháng khác hôm nay: ngày mặc định theo tháng của tab', () => {
  // Hôm nay 15/12/2026, mở tab THÁNG 3-2027 để ghi trước
  global.window = {
    SERVER_DATES: { today: '15/12/2026', yesterday: '14/12/2026' },
    SHEET_MONTH: { month: 3, year: 2027 }
  };
  try {
    // Không nói ngày → cùng ngày, theo tháng của tab (không phải 15/12/2026)
    assert.strictEqual(Parser.parse('mì cay 50k').date, '15/3/2027');
    // Ghi "15/3" thiếu năm → năm của tab (2027), không phải năm nay (2026)
    assert.strictEqual(Parser.parse('mì cay 50k ngày 15/3').date, '15/3/2027');
    // Ghi đủ năm thì tôn trọng năm khách ghi
    assert.strictEqual(Parser.parse('mì cay 50k ngày 15/3/2026').date, '15/3/2026');
    // Nói rõ "hôm nay" vẫn là hôm nay
    assert.strictEqual(Parser.parse('mì cay 50k hôm nay').date, '15/12/2026');
  } finally {
    delete global.window;
  }
});

test('parse — ngày mặc định theo tab bị kẹp theo số ngày của tháng', () => {
  global.window = {
    SERVER_DATES: { today: '31/12/2026', yesterday: '30/12/2026' },
    SHEET_MONTH: { month: 2, year: 2027 }
  };
  try {
    // Tháng 2/2027 chỉ có 28 ngày → mặc định 28/2/2027, không phải 31/2
    assert.strictEqual(Parser.parse('mì cay 50k').date, '28/2/2027');
  } finally {
    delete global.window;
  }
});

test('parse — tab tháng 1 mở từ 28/12: ngày mặc định là hôm nay, thiếu năm hiểu năm trước', () => {
  global.window = {
    SERVER_DATES: { today: '28/12/2026', yesterday: '27/12/2026' },
    SHEET_MONTH: { month: 1, year: 2027 }
  };
  try {
    assert.strictEqual(Parser.parse('mì cay 50k').date, '28/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k ngày 28/12').date, '28/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k ngày 29/12').date, '29/12/2026');
    assert.strictEqual(Parser.parse('mì cay 50k ngày 4/1').date, '4/1/2027');
  } finally {
    delete global.window;
  }
});

test('parse — tab không phải tab tháng (du lịch/staging) giữ ngày hôm nay', () => {
  global.window = {
    SERVER_DATES: { today: '15/12/2026', yesterday: '14/12/2026' },
    SHEET_MONTH: null
  };
  try {
    assert.strictEqual(Parser.parse('mì cay 50k').date, '15/12/2026');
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

test('parse — bỏ từ đệm khi parse, giữ câu gốc ở note', () => {
  const r = Parser.parse('ừ thì cà phê 30 nghìn anh trả nha');
  assert.strictEqual(r.amount, 30000);
  assert.strictEqual(r.category, 'Cà phê');
  assert.strictEqual(r.payer, 'anh');
  assert.match(r.note, /ừ thì/);
});

test('parse — không bỏ "em" (người trả) khi lọc từ đệm', () => {
  const r = Parser.parse('ờ em trả cà phê 20 nghìn nhé');
  assert.strictEqual(r.payer, 'em');
  assert.strictEqual(r.amount, 20000);
});

test('parse — sửa đơn vị tiền mất dấu hay gặp khi ồn', () => {
  assert.strictEqual(Parser.correctText('50 nghin'), '50 nghìn');
  assert.strictEqual(Parser.parse('mì cay 50 nghin').amount, 50000);
  assert.strictEqual(Parser.parse('tiền trọ 2 trieu').amount, 2000000);
  assert.strictEqual(Parser.parse('tiền trọ 2 trieu').category, 'Tiền nhà');
});
