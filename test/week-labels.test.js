const test = require('node:test');
const assert = require('node:assert');

const {
  weekRanges, weekOfDay, weekLabelsForMonth, weekSectionLabel,
  findWeekSectionRow, parseYearMonth, EMPTY_LABEL
} = require('../src/week-labels');

test('weekRanges — tháng 12/2026 (1/12 là Thứ Ba)', () => {
  const out = weekRanges(2026, 12);
  assert.deepStrictEqual(out.map(r => r.label), [
    '30/11-06/12',
    '07/12-13/12',
    '14/12-20/12',
    '21/12-27/12',
    '28/12-31/12'
  ]);
  assert.deepStrictEqual(out.map(r => [r.fromDay, r.toDay]), [
    [1, 6], [7, 13], [14, 20], [21, 27], [28, 31]
  ]);
});

test('weekRanges — tháng 1/2027 (1/1 là Thứ Sáu)', () => {
  const out = weekRanges(2027, 1);
  assert.deepStrictEqual(out.map(r => r.label), [
    '28/12-03/01',
    '04/01-10/01',
    '11/01-17/01',
    '18/01-24/01',
    '25/01-31/01'
  ]);
});

test('weekRanges — tháng 2/2027 chỉ có 4 tuần, tuần 5 dự phòng', () => {
  const out = weekRanges(2027, 2);
  assert.deepStrictEqual(out.map(r => r.label), [
    '01/02-07/02',
    '08/02-14/02',
    '15/02-21/02',
    '22/02-28/02'
  ]);
  assert.deepStrictEqual(weekLabelsForMonth(2027, 2), [
    '01/02-07/02', '08/02-14/02', '15/02-21/02', '22/02-28/02', EMPTY_LABEL
  ]);
});

test('weekRanges — tháng bắt đầu Chủ nhật (11/2026)', () => {
  const out = weekRanges(2026, 11);
  assert.strictEqual(out[0].label, '26/10-01/11');
  assert.deepStrictEqual([out[0].fromDay, out[0].toDay], [1, 1]);
});

test('weekOfDay — chọn đúng tuần theo ngày', () => {
  assert.strictEqual(weekOfDay(2027, 1, 1), 1);
  assert.strictEqual(weekOfDay(2027, 1, 3), 1);
  assert.strictEqual(weekOfDay(2027, 1, 4), 2);
  assert.strictEqual(weekOfDay(2027, 1, 24), 4);
  assert.strictEqual(weekOfDay(2027, 1, 25), 5);
  assert.strictEqual(weekOfDay(2027, 2, 28), 4);
  assert.strictEqual(weekOfDay(2027, 2, 29), 0);
});

test('weekSectionLabel — dòng tiêu đề tuần', () => {
  assert.strictEqual(weekSectionLabel('28/12-03/01'), 'TUẦN 28/12-03/01');
  assert.strictEqual(weekSectionLabel(EMPTY_LABEL), 'TUẦN DỰ PHÒNG');
  assert.strictEqual(weekSectionLabel(''), '');
});

test('findWeekSectionRow — tìm dòng tiêu đề tuần, kể cả có dòng trống', () => {
  const rows = [];
  rows[10] = ['TUẦN 01/02-07/02'];
  rows[11] = ['TỔNG CHI TUẦN 01'];
  rows[12] = ['01/02-07/02'];
  assert.strictEqual(findWeekSectionRow(rows, 12), 10);

  const gap = [];
  gap[10] = ['TUẦN 22/02-28/02'];
  gap[11] = [];
  gap[12] = ['TỔNG CHI TUẦN 04'];
  gap[13] = ['22/02-28/02'];
  assert.strictEqual(findWeekSectionRow(gap, 13), 10);

  assert.strictEqual(findWeekSectionRow([], 5), -1);
});

test('parseYearMonth', () => {
  assert.deepStrictEqual(parseYearMonth('2027-01'), { year: 2027, month: 1 });
  assert.deepStrictEqual(parseYearMonth('2027-1'), { year: 2027, month: 1 });
  assert.strictEqual(parseYearMonth('01/2027'), null);
  assert.strictEqual(parseYearMonth('2027-13'), null);
});
