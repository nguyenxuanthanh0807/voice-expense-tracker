const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  isWeeklyTable, weekNumberOf, checkSheetHealth, checkWorkbookHealth
} = require('../src/sheet-health');

const weekTable = (n, over = {}) => Object.assign({
  kind: 'expense',
  key: `TỔNG CHI TUẦN ${String(n).padStart(2, '0')}`,
  label: `TỔNG CHI TUẦN ${String(n).padStart(2, '0')}`,
  amountCol: 6,
  amountColType: 'CURRENCY',
  dateColType: 'DATE',
  hasAnhCol: true,
  hasEmCol: true
}, over);

const incomeTable = {
  kind: 'income', key: 'TỔNG THU CHẠY SHIP', label: 'TỔNG THU CHẠY SHIP',
  amountCol: 1, amountColType: 'CURRENCY', dateColType: 'TEXT'
};

test('isWeeklyTable / weekNumberOf — nhận diện bảng tuần, bỏ bảng TIỀN CHI CỦA ANH', () => {
  assert.strictEqual(isWeeklyTable(weekTable(3)), true);
  assert.strictEqual(isWeeklyTable(weekTable(3, { label: 'TIỀN CHI CỦA ANH' })), false);
  assert.strictEqual(weekNumberOf(weekTable(6)), 6);
});

test('checkSheetHealth — tháng 6 tuần (5/2027) đủ 6 bảng + thu nhập thì OK', () => {
  const tables = [1, 2, 3, 4, 5, 6].map(n => weekTable(n)).concat([incomeTable]);
  const res = checkSheetHealth({ title: 'THÁNG 5-2027' }, tables);
  assert.strictEqual(res.ok, true);
  assert.deepStrictEqual(res.issues, []);
});

test('checkSheetHealth — thiếu bảng tuần 06 thì báo lỗi', () => {
  const tables = [1, 2, 3, 4, 5].map(n => weekTable(n)).concat([incomeTable]);
  const res = checkSheetHealth({ title: 'THÁNG 5-2027' }, tables);
  assert.strictEqual(res.ok, false);
  assert.ok(res.issues.some(i => i.level === 'error' && /Thiếu bảng tuần 06/.test(i.message)));
});

test('checkSheetHealth — cột tiền TEXT cảnh báo; tab chỉ đọc bỏ qua', () => {
  const tables = [weekTable(1, { amountColType: 'TEXT' })];
  const res = checkSheetHealth({ title: 'DU LỊCH ĐÀ LẠT' }, tables);
  assert.ok(res.issues.some(i => i.level === 'warning' && /TEXT/.test(i.message)));
  const ro = checkSheetHealth({ title: 'TỔNG KẾT ĐÀ LẠT' }, []);
  assert.strictEqual(ro.skipped, true);
  assert.strictEqual(ro.ok, true);
});

test('checkWorkbookHealth — gộp lỗi/cảnh báo nhiều tab', () => {
  const res = checkWorkbookHealth([
    { sheet: { title: 'THÁNG 5-2027' }, tables: [1, 2, 3, 4, 5].map(n => weekTable(n)) },
    { sheet: { title: 'THÁNG 12-2026' }, tables: [weekTable(1, { amountColType: 'TEXT' }), incomeTable] }
  ]);
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors >= 1);
  assert.ok(res.warnings >= 1);
});
