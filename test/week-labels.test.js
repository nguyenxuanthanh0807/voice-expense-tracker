const test = require('node:test');
const assert = require('node:assert');

const {
  weekRanges, weekOfDay, weekLabelsForMonth, weekSectionLabel,
  findWeekSectionRow, parseYearMonth, EMPTY_LABEL
} = require('../src/week-labels');
const { weekOfDate } = require('../public/js/ui-table.js');

test('weekRanges — tháng 12/2026 (1/12 là Thứ Ba)', () => {
  const out = weekRanges(2026, 12);
  assert.deepStrictEqual(out.map(r => r.label), [
    '30/11-06/12',
    '07/12-13/12',
    '14/12-20/12',
    '21/12-27/12',
    '28/12-03/01'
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
  assert.deepStrictEqual(weekLabelsForMonth(2027, 2, 5), [
    '01/02-07/02', '08/02-14/02', '15/02-21/02', '22/02-28/02', EMPTY_LABEL
  ]);
});

test('weekRanges — tháng 3, 4/2027: tuần kết thúc Chủ nhật, nhãn giao thoa', () => {
  const mar = weekRanges(2027, 3);
  assert.strictEqual(mar.length, 5);
  assert.strictEqual(mar[4].label, '29/03-04/04');
  assert.deepStrictEqual([mar[4].fromDay, mar[4].toDay], [29, 31]);

  const apr = weekRanges(2027, 4);
  assert.strictEqual(apr.length, 5);
  assert.strictEqual(apr[0].label, '29/03-04/04');
  assert.deepStrictEqual([apr[0].fromDay, apr[0].toDay], [1, 4]);
  assert.strictEqual(apr[4].label, '26/04-02/05');
});

test('weekRanges — tháng 5, 8/2027 có 6 tuần (Thứ 2 → Chủ nhật)', () => {
  const may = weekRanges(2027, 5);
  assert.strictEqual(may.length, 6);
  assert.deepStrictEqual(may.map(r => r.label), [
    '26/04-02/05', '03/05-09/05', '10/05-16/05',
    '17/05-23/05', '24/05-30/05', '31/05-06/06'
  ]);
  const aug = weekRanges(2027, 8);
  assert.strictEqual(aug.length, 6);
  assert.strictEqual(aug[5].label, '30/08-05/09');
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

  // Ngày giao thoa: mỗi ngày thuộc tab tháng của nó (không trùng tuần)
  assert.strictEqual(weekOfDay(2027, 3, 29), 5);
  assert.strictEqual(weekOfDay(2027, 3, 31), 5);
  assert.strictEqual(weekOfDay(2027, 4, 1), 1);
  assert.strictEqual(weekOfDay(2027, 4, 4), 1);
  assert.strictEqual(weekOfDay(2027, 5, 31), 6);
  assert.strictEqual(weekOfDay(2027, 6, 1), 1);
});

test('weekOfDate (client) khớp weekOfDay (server) mọi ngày 2026–2030', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let day = 1; day <= days; day++) {
        const client = weekOfDate(`${day}/${month}/${year}`);
        const server = weekOfDay(year, month, day);
        assert.strictEqual(client, server, `${day}/${month}/${year}`);
      }
    }
  }
});

test('weekOfDate — tháng 5/2027 có tuần 6, ngày không hợp lệ trả 0', () => {
  assert.strictEqual(weekOfDate('31/5/2027'), 6);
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
