// =====================================================
// INVARIANTS — tuần / bảng / tab / ngày cho toàn bộ 2026–2030
// Đảm bảo: mỗi ngày thuộc đúng 1 tuần, chọn bảng tuần đúng, lệch tháng đúng.
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  weekRanges, weekOfDay, weekOwner, weekLabelsForMonth, EMPTY_LABEL
} = require('../shared/week');
const { pickWeekTable } = require('../src/table-options');
const {
  parseMonthTab, tabMonthOfTitle, entryDateParts, monthMismatch, monthMismatchResponse
} = require('../src/month-tab');

const pad2 = n => String(n).padStart(2, '0');
const tableForWeek = week => ({
  kind: 'expense',
  key: `TỔNG CHI TUẦN ${pad2(week)}`,
  label: `TỔNG CHI TUẦN ${pad2(week)}`
});

test('weekRanges — mọi tháng 2026–2030: 4–5 tuần, đúng Thứ 2 → CN, mỗi ngày thuộc đúng 1 tháng', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const ranges = weekRanges(year, month);
      assert.ok(ranges.length >= 4 && ranges.length <= 5, `${month}/${year}`);
      let nextDay = 1;
      ranges.forEach((r, i) => {
        assert.strictEqual(r.week, i + 1);
        assert.strictEqual(r.fromDay, nextDay, `${month}/${year} tuần ${r.week} fromDay`);
        assert.ok(r.toDay >= r.fromDay && r.toDay <= 31);
        const start = new Date(Date.UTC(r.start.y, r.start.m - 1, r.start.d));
        const end = new Date(Date.UTC(r.end.y, r.end.m - 1, r.end.d));
        assert.strictEqual(start.getUTCDay(), 1, `tuần ${r.week} ${month}/${year} bắt đầu Thứ 2`);
        assert.strictEqual(end.getUTCDay(), 0, `tuần ${r.week} ${month}/${year} kết thúc CN`);
        assert.strictEqual((end - start) / 86400000, 6, `tuần ${r.week} đủ 7 ngày`);
        assert.strictEqual(r.end.d, r.toDay, `tuần ${r.week} kết thúc trong tháng`);
        nextDay = r.toDay + 1;
      });
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      // Mỗi ngày thuộc đúng 1 tuần (tháng của Chủ nhật); ngày cuối tháng sang tháng sau → 0
      for (let d = 1; d <= days; d++) {
        const owner = weekOwner(year, month, d);
        assert.ok(owner);
        const hit = ranges.filter(r => d >= r.fromDay && d <= r.toDay);
        if (owner.year === year && owner.month === month) {
          assert.strictEqual(hit.length, 1, `${d}/${month}/${year} thuộc đúng 1 tuần`);
          assert.strictEqual(weekOfDay(year, month, d), hit[0].week);
          assert.strictEqual(owner.week, hit[0].week);
        } else {
          assert.strictEqual(hit.length, 0, `${d}/${month}/${year} thuộc tháng sau`);
          assert.strictEqual(weekOfDay(year, month, d), 0);
          assert.strictEqual(owner.year * 12 + owner.month,
            year * 12 + month + 1, `${d}/${month}/${year} chỉ sang tháng kế`);
        }
      }
      const labels = weekLabelsForMonth(year, month);
      assert.strictEqual(labels.length, 6);
      labels.slice(ranges.length).forEach(l => assert.strictEqual(l, EMPTY_LABEL));
    }
  }
});

test('pickWeekTable — mọi ngày 2026–2030 chọn đúng bảng tuần; ngày cuối tháng thuộc tháng sau giữ nguyên', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const ranges = weekRanges(year, month);
      const tables = ranges.map(r => tableForWeek(r.week));
      const tabMonth = { month, year };
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let d = 1; d <= days; d++) {
        const owner = weekOwner(year, month, d);
        const parts = entryDateParts(`${d}/${month}/${year}`, year);
        const res = pickWeekTable(tables, tables[0], parts, tabMonth);
        if (owner.month === month && owner.year === year) {
          assert.strictEqual(res.table.key, tables[owner.week - 1].key, `${d}/${month}/${year}`);
          if (owner.week === 1) assert.strictEqual(res.adjusted, null);
          else assert.deepStrictEqual(res.adjusted, { from: 1, to: owner.week });
        } else {
          // Ngày thuộc tuần 1 tháng sau → tab tháng này không tự chuyển
          assert.strictEqual(res.table.key, tables[0].key, `${d}/${month}/${year}`);
          assert.strictEqual(res.adjusted, null);
        }
      }
      // Ngày thuộc tháng khác hẳn → không tự chuyển tuần
      const other = entryDateParts(`15/${month === 12 ? 1 : month + 1}/${month === 12 ? year + 1 : year}`, year);
      const keep = pickWeekTable(tables, tables[0], other, tabMonth);
      assert.strictEqual(keep.table.key, tables[0].key);
      assert.strictEqual(keep.adjusted, null);
    }
  }
});

test('monthMismatch — tab tháng có năm, tab không năm, tab copy, giao thừa', () => {
  assert.strictEqual(monthMismatch('THÁNG 12-2026', '16/12/2026'), null);
  const mm = monthMismatch('THÁNG 12-2026', '1/1/2027');
  assert.ok(mm);
  assert.strictEqual(mm.tabMonth, 12);
  assert.strictEqual(mm.entryMonth, 1);
  assert.match(monthMismatchResponse('THÁNG 12-2026', '1/1/2027').error, /lệch|khác|tháng/i);

  // Tab không năm: chỉ so tháng
  assert.strictEqual(monthMismatch('THÁNG 12', '16/12/2030'), null);
  assert.ok(monthMismatch('THÁNG 12', '16/11/2026'));

  // Tab copy/staging không phải tab tháng chuẩn → không chặn lệch tháng
  assert.strictEqual(parseMonthTab('Bản sao của THÁNG 12'), null);
  assert.strictEqual(monthMismatch('Bản sao của THÁNG 12', '1/1/2027'), null);
  assert.deepStrictEqual(tabMonthOfTitle('Bản sao của THÁNG 12-2026'), { month: 12, year: 2026 });
});

test('entryDateParts — thiếu năm lấy năm của tab, có năm thì giữ nguyên', () => {
  assert.deepStrictEqual(entryDateParts('1/1', 2027), { d: 1, m: 1, y: 2027 });
  assert.deepStrictEqual(entryDateParts('1/1/2026', 2027), { d: 1, m: 1, y: 2026 });
  assert.strictEqual(entryDateParts('', 2027), null);
  assert.strictEqual(entryDateParts('32/13/2027', 2027), null);
});

test('ca biên thực tế — 28–31/12 → tháng 1, 29–31/3 → tháng 4, 31/5 → tháng 6', () => {
  assert.strictEqual(monthMismatch('THÁNG 1-2027', '28/12/2026'), null);
  assert.ok(monthMismatch('THÁNG 12-2026', '28/12/2026'));
  assert.strictEqual(monthMismatch('THÁNG 4-2027', '29/3/2027'), null);
  assert.ok(monthMismatch('THÁNG 3-2027', '29/3/2027'));
  assert.strictEqual(monthMismatch('THÁNG 6-2027', '31/5/2027'), null);
  assert.ok(monthMismatch('THÁNG 5-2027', '31/5/2027'));

  assert.strictEqual(weekOfDay(2027, 3, 29), 0);
  assert.strictEqual(weekOfDay(2027, 3, 31), 0);
  assert.deepStrictEqual(weekOwner(2027, 3, 29), { year: 2027, month: 4, week: 1 });
  assert.strictEqual(weekOfDay(2027, 4, 1), 1);
  assert.strictEqual(weekOfDay(2027, 4, 4), 1);
  assert.strictEqual(weekOfDay(2027, 5, 31), 0);
  assert.deepStrictEqual(weekOwner(2027, 5, 31), { year: 2027, month: 6, week: 1 });
  assert.strictEqual(weekOfDay(2027, 6, 1), 1);
  assert.strictEqual(weekRanges(2027, 2).length, 4);
  assert.strictEqual(weekRanges(2027, 5).length, 5);
  assert.strictEqual(weekRanges(2027, 8).length, 5);
});
