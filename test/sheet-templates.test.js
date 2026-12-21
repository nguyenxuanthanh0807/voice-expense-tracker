// =====================================================
// TEST SHEET-TEMPLATES — mẫu tab du lịch / trống (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');

const {
  buildTemplate, validateName, travelTemplate, blankTemplate, quoteTitle,
  flipDiffFormula, TRAVEL_CATEGORIES, TRAVEL_GOLDEN
} = require('../src/sheet-templates');

test('validateName — nhận tên hợp lệ', () => {
  assert.deepStrictEqual(validateName('  ĐÀ LẠT  '), { ok: true, name: 'ĐÀ LẠT' });
  assert.strictEqual(validateName('Đà Nẵng 2026').ok, true);
  assert.strictEqual(validateName('Sổ du lịch (1)').ok, true);
});

test('validateName — chặn tên rỗng / sai / trùng hệ thống', () => {
  assert.strictEqual(validateName('').ok, false);
  assert.strictEqual(validateName('A/B').ok, false);
  assert.strictEqual(validateName('TỔNG KẾT').ok, false);
  assert.strictEqual(validateName('MỤC TIÊU').ok, false);
  assert.strictEqual(validateName('x'.repeat(41)).ok, false);
});

test('travelTemplate — đúng tên tab, header, nhóm và trỏ về tab gốc ĐÀ LẠT', () => {
  const tpl = travelTemplate('ĐÀ LẠT');
  assert.strictEqual(tpl.dataTitle, 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(tpl.summaryTitle, 'TỔNG KẾT ĐÀ LẠT');
  assert.deepStrictEqual(tpl.dataHeaders, [
    'Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'
  ]);
  assert.deepStrictEqual(TRAVEL_CATEGORIES, [
    'Ăn uống', 'Di chuyển', 'Lưu trú', 'Vé & tour', 'Mua sắm', 'Y tế', 'Thuê xe'
  ]);
  assert.strictEqual(TRAVEL_GOLDEN.dataTitle, 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(TRAVEL_GOLDEN.summaryTitle, 'TỔNG KẾT ĐÀ LẠT');
  assert.strictEqual(tpl.summary, null);
  assert.deepStrictEqual(tpl.cloneFrom, TRAVEL_GOLDEN);
});

test('blankTemplate — chỉ có tab dữ liệu', () => {
  const tpl = blankTemplate('SỔ MỚI');
  assert.strictEqual(tpl.dataTitle, 'SỔ MỚI');
  assert.strictEqual(tpl.summaryTitle, null);
  assert.deepStrictEqual(tpl.dataHeaders, [
    'Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Chi tiết'
  ]);
});

test('buildTemplate — chọn mẫu và báo lỗi rõ ràng', () => {
  const travel = buildTemplate('travel', 'ĐÀ LẠT');
  assert.strictEqual(travel.ok, true);
  assert.strictEqual(travel.template.dataTitle, 'DU LỊCH ĐÀ LẠT');

  const blank = buildTemplate('blank', 'SỔ MỚI');
  assert.strictEqual(blank.ok, true);
  assert.strictEqual(blank.template.summaryTitle, null);

  assert.strictEqual(buildTemplate('sai', 'X').ok, false);
  assert.strictEqual(buildTemplate('travel', '').ok, false);
});

test('quoteTitle — bọc nháy đơn và escape nháy bên trong', () => {
  assert.strictEqual(quoteTitle('DU LỊCH ĐÀ LẠT'), "'DU LỊCH ĐÀ LẠT'");
  assert.strictEqual(quoteTitle("A'B"), "'A''B'");
});

test('flipDiffFormula — đảo C-B thành B-C, bỏ qua công thức lạ', () => {
  assert.strictEqual(flipDiffFormula('=C12-B12'), '=B12-C12');
  assert.strictEqual(flipDiffFormula('= C3 - B3 '), '=B3-C3');
  assert.strictEqual(flipDiffFormula('=B12-C12'), null);   // đã đúng chiều
  assert.strictEqual(flipDiffFormula('=C3-B4'), null);    // lệch số dòng
  assert.strictEqual(flipDiffFormula('=B14'), null);
  assert.strictEqual(flipDiffFormula(''), null);
  assert.strictEqual(flipDiffFormula(null), null);
});
