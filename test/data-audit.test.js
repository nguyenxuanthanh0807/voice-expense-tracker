// =====================================================
// TEST DATA-AUDIT — dò dòng "Tiền ứng" > 0 nhưng "Tiền chi" = 0
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const { fundColumnOf, findAmountAnomalies, auditSheetData } = require('../src/data-audit');

const table = {
  kind: 'expense', key: 'TỔNG CHI TUẦN 03', label: 'TỔNG CHI TUẦN 03',
  headerRow: 0, lastDataRow: 3, amountCol: 6, noteCol: 5,
  columnNames: ['NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
    'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi']
};

test('fundColumnOf — tìm đúng cột Tiền ứng (quỹ)', () => {
  assert.strictEqual(fundColumnOf(table), 3);
  assert.strictEqual(fundColumnOf({ columnNames: ['a', 'b'] }), -1);
});

test('findAmountAnomalies — bắt dòng có Tiền ứng > 0, Tiền chi = 0/trống', () => {
  const rows = [
    table.columnNames,
    ['12/12/2026', 0, 35000, 35000, 'Em', 'Bánh đô nốt 35k em trả', 35000, false],
    ['12/12/2026', 0, 0, 25000, 'Em', 'Cà phê em trả 25k', 0, false],
    ['12/12/2026', 0, 0, 15000, 'Em', 'Trà đá', '', false],
    ['13/12/2026', 0, 0, '', 'Em', 'Bình thường', 20000, false]
  ];
  const out = findAmountAnomalies('THÁNG 12', table, rows);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].row, 3);
  assert.match(out[0].note, /Cà phê/);
  assert.strictEqual(out[0].fund, 25000);
  assert.strictEqual(out[0].amount, 0);
  assert.strictEqual(out[1].row, 4);
});

test('findAmountAnomalies — bỏ qua bảng thu nhập / không có cột Tiền ứng', () => {
  assert.deepStrictEqual(findAmountAnomalies('S', { kind: 'income', amountCol: 1, columnNames: [] }, []), []);
  assert.deepStrictEqual(findAmountAnomalies('S', { kind: 'expense', amountCol: 6, headerRow: 0, lastDataRow: 1, noteCol: 5, columnNames: ['a'] },
    [['h'], ['x', 0, 0, 100, '', 'note', 0]]), []);
});

test('auditSheetData — gộp nhiều bảng', () => {
  const t2 = Object.assign({}, table, { key: 'T2', label: 'T2' });
  const rows = [
    table.columnNames,
    ['x', 0, 0, 25000, 'Em', 'Cà phê', 0, false]
  ];
  const out = auditSheetData('S', [table, t2], rows);
  assert.strictEqual(out.length, 2);
  assert.ok(out.every(x => x.row === 2));
});
