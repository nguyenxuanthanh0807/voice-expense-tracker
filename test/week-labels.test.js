const test = require('node:test');
const assert = require('node:assert');

const { weekendPairs, weekLabel, weekLabelsForMonth, parseYearMonth } = require('../src/week-labels');

test('weekendPairs — cuối tuần đầu tiên của tháng 12/2026', () => {
  assert.deepStrictEqual(weekendPairs(2026, 12, 3), [
    { start: 5, end: 6 },
    { start: 12, end: 13 },
    { start: 19, end: 20 }
  ]);
});

test('weekLabelsForMonth — tháng 1/2027 (1/1 là Thứ Sáu)', () => {
  assert.deepStrictEqual(weekLabelsForMonth(2027, 1), [
    'TUẦN 02-03/01',
    'TUẦN 09-10/01',
    'TUẦN 16-17/01'
  ]);
});

test('weekLabelsForMonth — tháng 2/2027', () => {
  assert.deepStrictEqual(weekLabelsForMonth(2027, 2), [
    'TUẦN 06-07/02',
    'TUẦN 13-14/02',
    'TUẦN 20-21/02'
  ]);
});

test('weekendPairs — tháng kết thúc đúng Thứ Bảy thì cặp chỉ còn 1 ngày', () => {
  // 31/01/2026 là Thứ Bảy
  assert.deepStrictEqual(weekendPairs(2026, 1, 6).slice(-1), [{ start: 31, end: 31 }]);
});

test('weekLabel / parseYearMonth', () => {
  assert.strictEqual(weekLabel({ start: 2, end: 3 }, 1), 'TUẦN 02-03/01');
  assert.deepStrictEqual(parseYearMonth('2027-01'), { year: 2027, month: 1 });
  assert.deepStrictEqual(parseYearMonth('2027-1'), { year: 2027, month: 1 });
  assert.strictEqual(parseYearMonth('01/2027'), null);
  assert.strictEqual(parseYearMonth('2027-13'), null);
});
