// =====================================================
// TEST STATS-SCOPE — gộp nhiều bảng tuần thành tổng tháng
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  weeklyExpenseTables, summarizeMonthMany, summarizeRangeMany, pickExpenseScope
} = require('../src/stats-scope');

function table(over) {
  return Object.assign({
    kind: 'expense',
    label: 'TỔNG CHI TUẦN 01',
    key: 't1',
    headerRow: 0,
    lastDataRow: 2,
    dateCol: 0,
    amountCol: 2,
    noteCol: 1,
    columnNames: ['NGÀY', 'Nội dung', 'Tiền chi']
  }, over || {});
}

function rows() {
  const r = [
    ['NGÀY', 'Nội dung', 'Tiền chi'],
    ['1/12/2026', 'cà phê', 30000],
    ['2/12/2026', 'mì cay', 50000]
  ];
  while (r.length < 10) r.push([]);
  r.push(['NGÀY', 'Nội dung', 'Tiền chi']);
  r.push(['5/12/2026', 'cà phê', 20000]);
  r.push([]);
  return r;
}

test('weeklyExpenseTables — chỉ lấy TỔNG CHI TUẦN, bỏ TIỀN CHI CỦA ANH', () => {
  const list = [
    table({ label: 'TỔNG CHI TUẦN 01', key: 'a' }),
    table({ label: 'TỔNG CHI TUẦN 02', key: 'b' }),
    table({ label: 'TIỀN CHI CỦA ANH', key: 'c' }),
    table({ label: 'TỔNG KẾT', key: 'd' })
  ];
  assert.deepStrictEqual(weeklyExpenseTables(list).map(t => t.key), ['a', 'b']);
});

test('summarizeMonthMany — cộng đúng nhiều bảng tuần', () => {
  const a = table({ label: 'TỔNG CHI TUẦN 01', key: 'a', headerRow: 0, lastDataRow: 2 });
  const b = table({ label: 'TỔNG CHI TUẦN 02', key: 'b', headerRow: 10, lastDataRow: 11 });
  const s = summarizeMonthMany(rows(), [a, b], '2026-12');

  assert.strictEqual(s.total, 100000);
  assert.strictEqual(s.count, 3);
  assert.strictEqual(s.max, 50000);
  assert.strictEqual(s.average, 33333);
  assert.strictEqual(s.byDay[0].total, 30000);
  assert.strictEqual(s.byDay[1].total, 50000);
  assert.strictEqual(s.byDay[4].total, 20000);
  assert.strictEqual(s.byWeek.find(w => w.week === 1).total, 80000);
  assert.strictEqual(s.byWeek.find(w => w.week === 2).total, 20000);
  assert.strictEqual(s.topNotes[0].note, 'cà phê');
  assert.strictEqual(s.topNotes[0].total, 50000);
  assert.strictEqual(s.topNotes[0].count, 2);
});

test('summarizeMonthMany — tuần theo bảng Sheet (không theo tuần lịch), bảng trống vẫn hiện', () => {
  const a = table({ label: 'TỔNG CHI TUẦN 01', key: 'a', headerRow: 0, lastDataRow: 2 });
  const b = table({ label: 'TỔNG CHI TUẦN 02', key: 'b', headerRow: 10, lastDataRow: 11 });
  const c = table({ label: 'TỔNG CHI TUẦN 04', key: 'c', headerRow: 20, lastDataRow: 20 });
  const s = summarizeMonthMany(rows(), [a, b, c], '2026-12');

  // 5/12 là tuần lịch 1 nhưng thuộc bảng TUẦN 02 → phải nằm ở tuần 2
  assert.deepStrictEqual(s.byWeek.map(w => w.week), [1, 2, 4]);
  const w2 = s.byWeek.find(w => w.week === 2);
  assert.strictEqual(w2.total, 20000);
  assert.strictEqual(w2.count, 1);
  assert.strictEqual(w2.from, 7);
  assert.strictEqual(w2.to, 13);
  assert.strictEqual(w2.label, '07/12-13/12');

  const w4 = s.byWeek.find(w => w.week === 4);
  assert.strictEqual(w4.total, 0);
  assert.strictEqual(w4.count, 0);
  assert.strictEqual(w4.from, 21);
  assert.strictEqual(w4.to, 27);
  assert.strictEqual(w4.label, '21/12-27/12');
});

test('summarizeRangeMany — cộng đúng theo khoảng ngày', () => {
  const a = table({ label: 'TỔNG CHI TUẦN 01', key: 'a', headerRow: 0, lastDataRow: 2 });
  const b = table({ label: 'TỔNG CHI TUẦN 02', key: 'b', headerRow: 10, lastDataRow: 11 });
  const s = summarizeRangeMany(rows(), [a, b], { d: 1, m: 12, y: 2026 }, { d: 2, m: 12, y: 2026 });
  assert.strictEqual(s.total, 80000);
  assert.strictEqual(s.count, 2);

  const all = summarizeRangeMany(rows(), [a, b], { d: 1, m: 12, y: 2026 }, { d: 31, m: 12, y: 2026 });
  assert.strictEqual(all.total, 100000);
});

test('pickExpenseScope — mặc định tất cả tuần, chỉ định thì đúng bảng', () => {
  const list = [
    table({ label: 'TỔNG CHI TUẦN 01', key: 'a' }),
    table({ label: 'TỔNG CHI TUẦN 02', key: 'b' }),
    table({ label: 'TIỀN CHI CỦA ANH', key: 'c' })
  ];

  const all = pickExpenseScope(list, '');
  assert.strictEqual(all.key, '__all__');
  assert.deepStrictEqual(all.tables.map(t => t.key), ['a', 'b']);

  const one = pickExpenseScope(list, 'b');
  assert.strictEqual(one.key, 'b');
  assert.strictEqual(one.tables.length, 1);
});
