// =====================================================
// INVARIANTS — tuần / bảng / tab / ngày cho toàn bộ 2026–2030
// Đảm bảo: mỗi ngày thuộc đúng 1 tuần, chọn bảng tuần đúng, lệch tháng đúng.
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  weekRanges, weekOfDay, weekLabelsForMonth, EMPTY_LABEL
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

test('weekRanges — mọi tháng 2026–2030: phủ kín ngày, không trùng, đúng Thứ 2 → CN', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const ranges = weekRanges(year, month);
      assert.ok(ranges.length >= 4 && ranges.length <= 6, `${month}/${year}`);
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
        nextDay = r.toDay + 1;
      });
      assert.strictEqual(nextDay, ranges[ranges.length - 1].toDay + 1);
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      assert.strictEqual(ranges[ranges.length - 1].toDay, days);
      // Mỗi ngày thuộc đúng 1 tuần
      for (let d = 1; d <= days; d++) {
        const hit = ranges.filter(r => d >= r.fromDay && d <= r.toDay);
        assert.strictEqual(hit.length, 1, `${d}/${month}/${year} thuộc đúng 1 tuần`);
        assert.strictEqual(weekOfDay(year, month, d), hit[0].week);
      }
      const labels = weekLabelsForMonth(year, month);
      assert.strictEqual(labels.length, 6);
      labels.slice(ranges.length).forEach(l => assert.strictEqual(l, EMPTY_LABEL));
    }
  }
});

test('pickWeekTable — mọi ngày 2026–2030 chọn đúng bảng tuần của tháng, không nhảy sai tháng', () => {
  for (let year = 2026; year <= 2030; year++) {
    for (let month = 1; month <= 12; month++) {
      const ranges = weekRanges(year, month);
      const tables = ranges.map(r => tableForWeek(r.week));
      const tabMonth = { month, year };
      const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
      for (let d = 1; d <= days; d++) {
        const parts = entryDateParts(`${d}/${month}/${year}`, year);
        const want = weekOfDay(year, month, d);
        const res = pickWeekTable(tables, tables[0], parts, tabMonth);
        assert.strictEqual(res.table.key, tables[want - 1].key, `${d}/${month}/${year}`);
        if (want === 1) assert.strictEqual(res.adjusted, null);
        else assert.deepStrictEqual(res.adjusted, { from: 1, to: want });
      }
      // Ngày sang tháng khác → không tự chuyển tuần
      const other = entryDateParts(`1/${month === 12 ? 1 : month + 1}/${month === 12 ? year + 1 : year}`, year);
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

test('ca biên thực tế — 29–31/3, 1–4/4, 31/5 (Tuần 06), 1/6, tháng 4 tuần', () => {
  assert.strictEqual(weekOfDay(2027, 3, 29), 5);
  assert.strictEqual(weekOfDay(2027, 3, 31), 5);
  assert.strictEqual(weekOfDay(2027, 4, 1), 1);
  assert.strictEqual(weekOfDay(2027, 4, 4), 1);
  assert.strictEqual(weekOfDay(2027, 5, 31), 6);
  assert.strictEqual(weekOfDay(2027, 6, 1), 1);
  assert.strictEqual(weekRanges(2027, 2).length, 4);
  assert.strictEqual(weekRanges(2027, 5).length, 6);
  assert.strictEqual(weekRanges(2027, 8).length, 6);
});
