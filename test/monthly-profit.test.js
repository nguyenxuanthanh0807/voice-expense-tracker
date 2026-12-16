// =====================================================
// TEST MONTHLY-PROFIT — Thu – Chi – Lời/Lỗ theo tháng
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { detectTables } = require('../src/tables');
const { monthlyProfit } = require('../src/monthly-profit');
const fixtures = require('../test-support/fixtures');

function sheetWithIncome() {
  const wb = fixtures.workbookWithIncome();
  const sheet = wb[0];
  const rows = JSON.parse(JSON.stringify(sheet.rows));
  const tables = detectTables(rows, sheet.tables);
  return { rows, tables };
}

test('monthlyProfit — lời: thu cả bảng thu nhập trừ chi các bảng tuần', () => {
  const { rows, tables } = sheetWithIncome();
  const p = monthlyProfit(rows, tables, '2026-12');

  assert.strictEqual(p.hasIncome, true);
  // 654.321 (21-22/11) + 750.000 (6/12) — không lọc theo ngày, giống Mục tiêu
  assert.strictEqual(p.income, 1404321);
  assert.strictEqual(p.expense, 20000);
  assert.strictEqual(p.profit, 1384321);
  assert.strictEqual(p.status, 'profit');
});

test('monthlyProfit — lỗ khi chi lớn hơn thu', () => {
  const { rows, tables } = sheetWithIncome();
  rows[3][6] = 2000000; // Tiền chi = 2.000.000
  const p = monthlyProfit(rows, tables, '2026-12');

  assert.strictEqual(p.expense, 2000000);
  assert.strictEqual(p.profit, -595679);
  assert.strictEqual(p.status, 'loss');
});

test('monthlyProfit — hoà vốn khi thu = chi', () => {
  const { rows, tables } = sheetWithIncome();
  rows[8][1] = 10000;
  rows[9][1] = 10000;
  const p = monthlyProfit(rows, tables, '2026-12');

  assert.strictEqual(p.income, 20000);
  assert.strictEqual(p.profit, 0);
  assert.strictEqual(p.status, 'even');
});

test('monthlyProfit — tab chưa có bảng thu nhập: không báo lỗ', () => {
  const wb = fixtures.workbook();
  const sheet = wb[0];
  const tables = detectTables(sheet.rows, sheet.tables);
  const p = monthlyProfit(sheet.rows, tables, '2026-12');

  assert.strictEqual(p.hasIncome, false);
  assert.strictEqual(p.income, 0);
  assert.strictEqual(p.expense, 20000);
  assert.strictEqual(p.status, 'unknown');
});
