// =====================================================
// TEST PROTECT-PLAN — vùng bảo vệ cột công thức / tiêu đề / dòng tổng
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { buildProtectionPlan, buildFormulaProtectionPlan, rangesOverlap, isTotalFormula } = require('../src/protect-plan');

const table = {
  label: 'TỔNG CHI TUẦN 01', startCol: 0, headerRow: 0, lastDataRow: 2, endRow: 4,
  columnNames: ['NGÀY', 'Chi phí (Anh trả)', 'Chi phí (Em trả)', 'Tiền ứng (quỹ)',
    'Đã phê duyệt', 'Nội dung', 'Tiền chi', 'Ai Chi']
};
const formulaRows = [
  table.columnNames,
  ['12/12', '=IF(H2=TRUE;G2;"0")', '=IF(H2=FALSE;G2;"0")', '', '=IF(H2=TRUE;"Anh";"Em")', 'cà phê', 25000, false],
  ['12/12', '=IF(H3=TRUE;G3;"0")', '=IF(H3=FALSE;G3;"0")', '', '=IF(H3=TRUE;"Anh";"Em")', 'mì cay', 50000, false],
  ['', '=SUM(T[Chi phí (Anh trả)])', '=SUM(T[Chi phí (Em trả)])', '', '=T[[#TOTALS],[Chi phí (Anh trả)]]', '', '=SUM(T[Tiền chi ])']
];

test('buildProtectionPlan — bảo vệ tiêu đề, cột công thức, dòng tổng; không bảo vệ cột nhập tay', () => {
  const plan = buildProtectionPlan({ sheetId: 1, tables: [table], formulaRows });
  assert.ok(plan.some(p => /tiêu đề/.test(p.description)));
  assert.ok(plan.some(p => /cột công thức Chi phí \(Anh trả\)/.test(p.description)));
  assert.ok(plan.some(p => /cột công thức Chi phí \(Em trả\)/.test(p.description)));
  assert.ok(plan.some(p => /cột công thức Đã phê duyệt/.test(p.description)));
  assert.ok(plan.some(p => /dòng tổng/.test(p.description)));
  // Không bảo vệ cột Nội dung / Tiền chi / Ai Chi / Ngày
  assert.ok(!plan.some(p => /Nội dung|Tiền chi|Ai Chi|NGÀY/.test(p.description)));
});

test('buildFormulaProtectionPlan — gộp ô công thức liền nhau trên cùng dòng', () => {
  const rows = [
    ['Chuyến đi', 'ĐÀ LẠT', '', 'CHI TIÊU'],
    ['', '=B8+B9', '', '=SUM(A2:A9)', '=IF(B10>0;B10;0)'],
    ['Tổng cộng', '=SUM(B2:B3)', '=B4', '=B5-C5']
  ];
  const plan = buildFormulaProtectionPlan({ sheetId: 7, formulaRows: rows });
  assert.strictEqual(plan.length, 3);
  assert.deepStrictEqual(
    plan.map(p => [p.startRowIndex, p.startColumnIndex, p.endColumnIndex]),
    [[1, 1, 2], [1, 3, 5], [2, 1, 4]]
  );
  assert.ok(plan.every(p => p.sheetId === 7 && /công thức dòng/.test(p.description)));
});

test('buildFormulaProtectionPlan — không có công thức thì rỗng', () => {
  assert.deepStrictEqual(buildFormulaProtectionPlan({ sheetId: 1, formulaRows: [['a', 'b']] }), []);
});

test('rangesOverlap — phát hiện giao nhau', () => {
  const a = { sheetId: 1, startRowIndex: 1, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 2 };
  const b = { sheetId: 1, startRowIndex: 2, endRowIndex: 4, startColumnIndex: 1, endColumnIndex: 3 };
  const c = { sheetId: 1, startRowIndex: 1, endRowIndex: 2, startColumnIndex: 2, endColumnIndex: 3 };
  assert.strictEqual(rangesOverlap(a, b), true);
  assert.strictEqual(rangesOverlap(a, c), false);
  assert.strictEqual(rangesOverlap(a, { ...b, sheetId: 2 }), false);
});

test('isTotalFormula — nhận SUM và structured totals', () => {
  assert.strictEqual(isTotalFormula('=SUM(A1:A5)'), true);
  assert.strictEqual(isTotalFormula('=T[[#TOTALS],[Chi phí (Anh trả)]]'), true);
  assert.strictEqual(isTotalFormula('=IF(H2=TRUE;G2;"0")'), false);
});
