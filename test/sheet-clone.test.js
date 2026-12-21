// =====================================================
// TEST SHEET-CLONE — đổi tham chiếu + dọn dữ liệu tab tổng kết (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const {
  rewriteSheetRefs, planSummaryEdits, editToRequest
} = require('../src/sheet-clone');
const { travelTemplateSheets } = require('../test-support/fixtures');

function goldenSummaryValues() {
  return travelTemplateSheets().find(s => s.title === 'TỔNG KẾT ĐÀ LẠT').rows;
}

function findEdit(edits, row, col) {
  return edits.find(e => e.row === row && e.col === col);
}

test('rewriteSheetRefs — đổi tên tab trong mọi công thức, bỏ qua text thường', () => {
  const f = "=SUMIF('DU LỊCH ĐÀ LẠT'!E:E;A14;'DU LỊCH ĐÀ LẠT'!C:C)";
  assert.strictEqual(
    rewriteSheetRefs(f, 'DU LỊCH ĐÀ LẠT', 'DU LỊCH NHA TRANG'),
    "=SUMIF('DU LỊCH NHA TRANG'!E:E;A14;'DU LỊCH NHA TRANG'!C:C)"
  );
  assert.strictEqual(rewriteSheetRefs('DU LỊCH ĐÀ LẠT', 'DU LỊCH ĐÀ LẠT', 'X'), 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(rewriteSheetRefs(123, 'A', 'B'), 123);
});

test('planSummaryEdits — đổi tên chuyến, xoá ô nhập + plan, giữ công thức', () => {
  const edits = planSummaryEdits(goldenSummaryValues(), {
    fromDataTitle: 'DU LỊCH ĐÀ LẠT',
    toDataTitle: 'DU LỊCH NHA TRANG',
    tripName: 'NHA TRANG'
  });

  assert.deepStrictEqual(findEdit(edits, 3, 1), { row: 3, col: 1, value: 'NHA TRANG' });
  for (const [row, col] of [[4, 1], [5, 1], [8, 1], [9, 1], [10, 1], [4, 4]]) {
    assert.deepStrictEqual(findEdit(edits, row, col), { row, col, value: null });
  }

  // Plan rows H6:O7 bị xoá; dòng Tổng plan H36:O36 giữ nguyên
  assert.strictEqual(findEdit(edits, 6, 7).value, null);
  assert.strictEqual(findEdit(edits, 6, 12).value, null);
  assert.strictEqual(findEdit(edits, 7, 12).value, null);
  assert.strictEqual(findEdit(edits, 36, 12), undefined);
  assert.strictEqual(findEdit(edits, 36, 7), undefined);

  // Công thức trỏ tab mới, giữ nguyên công thức không tham chiếu dữ liệu
  assert.strictEqual(
    findEdit(edits, 5, 4).value,
    "=SUM('DU LỊCH NHA TRANG'!C2:C)"
  );
  assert.strictEqual(
    findEdit(edits, 14, 2).value,
    "=SUMIF('DU LỊCH NHA TRANG'!E:E;A14;'DU LỊCH NHA TRANG'!C:C)"
  );
  assert.match(findEdit(edits, 61, 0).value, /QUERY\('DU LỊCH NHA TRANG'!A2:F/);
  assert.strictEqual(findEdit(edits, 11, 1), undefined);   // =B8+B9+B10 giữ nguyên
  assert.strictEqual(findEdit(edits, 6, 4), undefined);    // =B11-E5 giữ nguyên
});

test('planSummaryEdits — thiếu nhãn/khối plan thì báo lỗi rõ', () => {
  assert.throws(
    () => planSummaryEdits([['TỔNG KẾT']], {
      fromDataTitle: 'A', toDataTitle: 'B', tripName: 'X'
    }),
    /Chuyến đi/
  );
  assert.throws(
    () => planSummaryEdits([['Chuyến đi', 'A']], {
      fromDataTitle: 'A', toDataTitle: 'B', tripName: 'X'
    }),
    /KẾ HOẠCH CHI TIẾT/
  );
});

test('editToRequest — tạo updateCells đúng kiểu giá trị', () => {
  const formula = editToRequest(9, { row: 2, col: 1, value: '=SUM(A1:A2)' });
  assert.strictEqual(formula.updateCells.rows[0].values[0].userEnteredValue.formulaValue, '=SUM(A1:A2)');
  assert.strictEqual(formula.updateCells.range.startRowIndex, 1);
  assert.strictEqual(formula.updateCells.range.startColumnIndex, 1);

  const text = editToRequest(9, { row: 3, col: 1, value: 'NHA TRANG' });
  assert.strictEqual(text.updateCells.rows[0].values[0].userEnteredValue.stringValue, 'NHA TRANG');

  const cleared = editToRequest(9, { row: 4, col: 1, value: null });
  assert.deepStrictEqual(cleared.updateCells.rows[0].values[0].userEnteredValue, {});
});
