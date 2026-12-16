// =====================================================
// GOLDEN CORPUS — câu nói thật → Parser.parse → kết quả mong đợi
// Chặn hồi quy khi sửa parser / correctText (ưu tiên luồng voice note).
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const Parser = require('../public/js/parser.js');

function withToday(fn) {
  const prev = global.window;
  global.window = { SERVER_DATES: { today: '16/12/2026', yesterday: '15/12/2026' } };
  try { fn(); } finally {
    if (prev === undefined) delete global.window;
    else global.window = prev;
  }
}

const CASES = [
  { text: 'cơm tấm chín lăm k em trả', amount: 95000, payer: 'em', category: 'Cơm tấm', date: '16/12/2026' },
  { text: 'mì cay 50 nghìn anh trả', amount: 50000, payer: 'anh', category: 'Mì cay', date: '16/12/2026' },
  { text: 'đổ xăng hai trăm nghìn anh trả', amount: 200000, payer: 'anh', category: 'Xăng', date: '16/12/2026' },
  { text: 'cà phê hai xị', amount: 200000, payer: 'em', category: 'Cà phê', date: '16/12/2026' },
  { text: 'trà sữa hai mươi lăm nghìn', amount: 25000, category: 'Trà sữa' },
  { text: 'tiền điện 350k hôm qua', amount: 350000, category: 'Điện nước', date: '15/12/2026' },
  { text: 'xăng xe 100k hôm kia', amount: 100000, category: 'Xăng', date: '14/12/2026' },
  { text: 'lương tháng này 10 triệu', amount: 10000000, type: 'income', typeSource: 'keyword' },
  { text: 'thu nhập bán hàng 2 triệu', amount: 2000000, type: 'income', typeSource: 'keyword' },
  { text: 'thu nhập hôm nay sáu trăm năm mươi nghìn', amount: 650000, type: 'income', typeSource: 'keyword' },
  { text: 'gửi xe 5 nghìn', amount: 5000, category: 'Gửi xe' },
  { text: 'ăn sáng 20k', amount: 20000, category: 'Ăn sáng' },
  { text: 'bánh mì ba chục', amount: 30000, category: 'Bánh mì' },
  { text: 'đi chợ hai trăm rưỡi', amount: 250000, category: 'Đi chợ' },
  { text: 'mua sắm 1tr5', amount: 1500000, category: '' },
  { text: 'trả tiền nhà 3 triệu', amount: 3000000, category: 'Tiền nhà' },
  { text: 'mua thuốc 45k', amount: 45000, category: 'Thuốc' },
  { text: 'AHA 830k', amount: 830000, type: 'expense', typeSource: 'default', category: '' },
  { text: 'hoàn tiền -50k', amount: -50000 },
  { text: 'không có số tiền nào cả', amount: 0 }
];

test('golden corpus — câu nói thật parse ra đúng số tiền/ngày/người trả/loại', () => {
  withToday(() => {
    for (const c of CASES) {
      const r = Parser.parse(c.text);
      const where = JSON.stringify(c.text);
      assert.strictEqual(r.amount, c.amount, where + ' amount');
      if (c.payer) assert.strictEqual(r.payer, c.payer, where + ' payer');
      if (c.category !== undefined) assert.strictEqual(r.category, c.category, where + ' category');
      if (c.date) assert.strictEqual(r.date, c.date, where + ' date');
      if (c.type) assert.strictEqual(r.type, c.type, where + ' type');
      if (c.typeSource) assert.strictEqual(r.typeSource, c.typeSource, where + ' typeSource');
    }
  });
});

test('golden corpus — câu không có số tiền vẫn tạo được khoản (amount 0, note gốc)', () => {
  withToday(() => {
    const r = Parser.parse('không có số tiền nào cả');
    assert.strictEqual(r.amount, 0);
    assert.strictEqual(r.note, 'không có số tiền nào cả');
  });
});
