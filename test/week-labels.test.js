const test = require('node:test');
const assert = require('node:assert');

const {
  weekRanges, weekOfDay, weekOwner, inferYear, weekLabelsForMonth, weekSectionLabel,
  findWeekSectionRow, parseYearMonth, EMPTY_LABEL
} = require('../src/week-labels');
const { weekOfDate } = require('../public/js/ui-table.js');

test('weekRanges — tháng 12/2026 chốt 27/12, tuần 28/12-03/01 thuộc tháng 1', () => {
  const out = weekRanges(2026, 12);
  assert.deepStrictEqual(out.map(r => r.label), [
    '30/11-06/12',
    '07/12-13/12',
    '14/12-20/12',
    '21/12-27/12'
  ]);
  assert.deepStrictEqual(out.map(r => [r.fromDay, r.toDay]), [
    [1, 6], [7, 13], [14, 20], [21, 27]
  ]);
});

test('weekRanges — tháng 1/2027 (1/1 là Thứ Sáu), tuần 1 = 28/12-03/01', () => {
  const out = weekRanges(2027, 1);
  assert.deepStrictEqual(out.map(r => r.label), [
    '28/12-03/01',
    '04/01-10/01',
    '11/01-17/01',
    '18/01-24/01',
    '25/01-31/01'
  ]);
  assert.deepStrictEqual(out.map(r => [r.fromDay, r.toDay]), [
    [1, 3], [4, 10], [11, 17], [18, 24], [25, 31]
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
  assert.deepStrictEqual(weekLabelsForMonth(2027, 2, 5), [
    '01/02-07/02', '08/02-14/02', '15/02-21/02', '22/02-28/02', EMPTY_LABEL
  ]);
});

test('weekRanges — tháng 3, 4/2027: 29-31/3 thuộc tháng 4, 26-30/4 thuộc tháng 5', () => {
  const mar = weekRanges(2027, 3);
  assert.strictEqual(mar.length, 4);
  assert.strictEqual(mar[3].label, '22/03-28/03');

  const apr = weekRanges(2027, 4);
  assert.strictEqual(apr.length, 4);
  assert.strictEqual(apr[0].label, '29/03-04/04');
  assert.deepStrictEqual([apr[0].fromDay, apr[0].toDay], [1, 4]);
  assert.strictEqual(apr[3].label, '19/04-25/04');

  const may = weekRanges(2027, 5);
  assert.strictEqual(may.length, 5);
  assert.deepStrictEqual(may.map(r => r.label), [
    '26/04-02/05', '03/05-09/05', '10/05-16/05',
    '17/05-23/05', '24/05-30/05'
  ]);
});

test('weekRanges — tháng 8/2027 có 5 tuần (30-31/8 thuộc tháng 9)', () => {
  const aug = weekRanges(2027, 8);
  assert.strictEqual(aug.length, 5);
  assert.deepStrictEqual(aug.map(r => r.label), [
    '26/07-01/08', '02/08-08/08', '09/08-15/08',
    '16/08-22/08', '23/08-29/08'
  ]);
});

test('weekRanges — tháng bắt đầu Chủ nhật (11/2026)', () => {
  const out = weekRanges(2026, 11);
  assert.strictEqual(out.length, 5);
  assert.strictEqual(out[0].label, '26/10-01/11');
  assert.deepStrictEqual([out[0].fromDay, out[0].toDay], [1, 1]);
});

test('weekOwner — tuần thuộc tháng của Chủ nhật (tuần chứa mùng 1)', () => {
  assert.deepStrictEqual(weekOwner(2026, 12, 27), { year: 2026, month: 12, week: 4 });
  assert.deepStrictEqual(weekOwner(2026, 12, 28), { year: 2027, month: 1, week: 1 });
  assert.deepStrictEqual(weekOwner(2026, 12, 31), { year: 2027, month: 1, week: 1 });
  assert.deepStrictEqual(weekOwner(2027, 1, 1), { year: 2027, month: 1, week: 1 });
  assert.deepStrictEqual(weekOwner(2027, 1, 4), { year: 2027, month: 1, week: 2 });
  assert.deepStrictEqual(weekOwner(2027, 3, 29), { year: 2027, month: 4, week: 1 });
  assert.deepStrictEqual(weekOwner(2027, 4, 26), { year: 2027, month: 5, week: 1 });
  assert.deepStrictEqual(weekOwner(2027, 5, 30), { year: 2027, month: 5, week: 5 });
  assert.deepStrictEqual(weekOwner(2027, 5, 31), { year: 2027, month: 6, week: 1 });
  assert.strictEqual(weekOwner(2027, 2, 29), null);
  assert.strictEqual(weekOwner(2027, 13, 1), null);
});

test('inferYear — ngày thiếu năm suy theo tháng của tab', () => {
  assert.strictEqual(inferYear(28, 12, { month: 1, year: 2027 }), 2026);
  assert.strictEqual(inferYear(31, 12, { month: 1, year: 2027 }), 2026);
  assert.strictEqual(inferYear(5, 1, { month: 1, year: 2027 }), 2027);
  assert.strictEqual(inferYear(29, 3, { month: 4, year: 2027 }), 2027);
  assert.strictEqual(inferYear(15, 3, { month: 3, year: 2027 }), 2027);
  assert.strictEqual(inferYear(15, 3, null), null);
});

test('weekOfDay — chọn đúng tuần của tháng; ngày thuộc tháng sau trả 0', () => {
  assert.strictEqual(weekOfDay(2027, 1, 1), 1);
  assert.strictEqual(weekOfDay(2027, 1, 3), 1);
  assert.strictEqual(weekOfDay(2027, 1, 4), 2);
  assert.strictEqual(weekOfDay(2027, 1, 24), 4);
  assert.strictEqual(weekOfDay(2027, 1, 25), 5);
  assert.strictEqual(weekOfDay(2027, 2, 28), 4);
  assert.strictEqual(weekOfDay(2027, 2, 29), 0);

  // 28-31/12 thuộc tháng 1/2027 tuần 1 (không phải tháng 12)
  assert.strictEqual(weekOfDay(2026, 12, 27), 4);
  assert.strictEqual(weekOfDay(2026, 12, 28), 0);
  assert.strictEqual(weekOfDay(2027, 1, 1), 1);

  // Ngày giao thoa thuộc tháng sau
  assert.strictEqual(weekOfDay(2027, 3, 29), 0);
  assert.strictEqual(weekOfDay(2027, 3, 31), 0);
  assert.strictEqual(weekOfDay(2027, 4, 1), 1);
  assert.strictEqual(weekOfDay(2027, 4, 4), 1);
  assert.strictEqual(weekOfDay(2027, 5, 31), 0);
  assert.strictEqual(weekOfDay(2027, 6, 1), 1);
});

test('weekOfDate (client) khớp weekOwner mọi ngày 2026–2030', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let day = 1; day <= days; day++) {
        const owner = weekOwner(year, month, day);
        const client = weekOfDate(`${day}/${month}/${year}`);
        assert.strictEqual(client, owner.week, `${day}/${month}/${year}`);
      }
    }
  }
});

test('weekOfDate — 31/5/2027 thuộc tháng 6 tuần 1, ngày không hợp lệ trả 0', () => {
  assert.strictEqual(weekOfDate('30/5/2027'), 5);
  assert.strictEqual(weekOfDate('31/5/2027'), 1);
  assert.strictEqual(weekOfDate('1/6/2027'), 1);
  assert.strictEqual(weekOfDate('31/2/2027'), 0);
  assert.strictEqual(weekOfDate(''), 0);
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
