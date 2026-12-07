const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

// Module tách riêng phải require được độc lập (không cần nạp cả server)
const config = require('../src/config');
const time = require('../src/time');
const tables = require('../src/tables');

test('config — có hằng số cần thiết', () => {
  assert.ok(config.HIGHLIGHT_COLOR);
  assert.ok(config.NO_FILL_COLOR);
  assert.deepStrictEqual(config.NO_FILL_COLOR, { red: 1, green: 1, blue: 1 });
  assert.ok(config.isHighlightColor(config.HIGHLIGHT_COLOR));
});

test('time — getTodayVN / getYesterdayVN đúng định dạng và lệch 1 ngày', () => {
  const parse = s => {
    const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(s);
    assert.ok(m, 'sai định dạng: ' + s);
    return Date.UTC(Number(m[3]), Number(m[2]) - 1, Number(m[1]));
  };
  const today = time.getTodayVN();
  const yest = time.getYesterdayVN();
  assert.strictEqual(parse(today) - parse(yest), 86400000);
});

test('time — withTime thêm giờ khi chưa có', () => {
  assert.match(time.withTime('7/12/2026'), /^7\/12\/2026 \d{2}:\d{2}:\d{2}$/);
  assert.strictEqual(time.withTime('7/12/2026 10:00'), '7/12/2026 10:00');
});

test('tables — dùng được độc lập, không cần server.js', () => {
  const rows = [
    ['NGÀY', 'Chi phí (anh trả)', 'Chi phí (em trả)', 'Tiền chi', 'Ghi chú'],
    ['6/12/2026', '0', '15.000 đ', '15000', 'bánh tiêu']
  ];
  const list = tables.detectTables(rows);
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].dateCol, 0);
  assert.strictEqual(list[0].amountCol, 3);
  const v = tables.buildRowValues(list[0], { date: '7/12/2026', note: 'mì cay', amount: 50000 });
  assert.match(String(v[0]), /^7\/12\/2026 /);
  assert.strictEqual(v[3], 50000);
});
