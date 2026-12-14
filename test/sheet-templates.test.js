// =====================================================
// TEST SHEET-TEMPLATES — mẫu tab du lịch / trống (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');

const {
  buildTemplate, validateName, travelTemplate, blankTemplate, quoteTitle,
  flipDiffFormula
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

test('travelTemplate — đúng tên tab, header và tab tổng kết', () => {
  const tpl = travelTemplate('ĐÀ LẠT');
  assert.strictEqual(tpl.dataTitle, 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(tpl.summaryTitle, 'TỔNG KẾT ĐÀ LẠT');
  assert.deepStrictEqual(tpl.dataHeaders, [
    'Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'
  ]);
  assert.ok(tpl.categories.includes('Ăn uống'));
  assert.strictEqual(tpl.summary.rows.length, 64);
  assert.deepStrictEqual(tpl.summary.totalRows, [27, 31]);
  assert.strictEqual(tpl.summary.rows[18][0], 'Nhóm');
  assert.strictEqual(tpl.summary.rows[18][1], 'Dự kiến');
  assert.strictEqual(tpl.summary.rows[18][2], 'Thực tế');
  assert.strictEqual(tpl.summary.rows[26][0], 'Tổng cộng');
  assert.strictEqual(tpl.summary.rows[30][0], 'Tổng Anh + Em');
  assert.strictEqual(tpl.summary.rows[62][0], 'CHƯA PHÂN NHÓM');
  assert.strictEqual(tpl.summary.rows[63][0], 'Ngày');
  assert.strictEqual(tpl.summary.unassignedStartRow, 65);
  assert.match(tpl.summary.unassignedFormula, /QUERY\(/);
});

test('travelTemplate — khối KẾ HOẠCH CHI TIẾT nằm trước CHƯA PHÂN NHÓM', () => {
  const tpl = travelTemplate('ĐÀ LẠT');
  const s = tpl.summary;
  assert.strictEqual(s.plan.titleRow, 34);
  assert.strictEqual(s.plan.firstRow, 37);
  assert.strictEqual(s.plan.lastRow, 60);
  assert.strictEqual(s.plan.totalRow, 61);
  assert.strictEqual(s.rows[33][0], 'KẾ HOẠCH CHI TIẾT');
  assert.deepStrictEqual(s.rows[35], [
    'Ngày', 'Giờ', 'Hoạt động', 'Địa điểm', 'Nhóm', 'Dự kiến', 'Ai trả', 'Ghi chú'
  ]);
  assert.strictEqual(s.rows[37].length, 8);            // dòng nhập rỗng
  assert.strictEqual(s.rows[60][0], 'Tổng plan');
  assert.strictEqual(s.rows[60][5], '=SUM($F$37:$F$60)');
  assert.match(s.rows[60][7], /Đã cộng đủ vào THEO NHÓM/);
  // Dự kiến theo nhóm trỏ vào khối plan cùng tab
  assert.strictEqual(s.rows[19][1], '=SUMIF($E$37:$E$60;A20;$F$37:$F$60)');
  // Plan đứng trước khối QUERY để không bị tràn đè
  assert.ok(s.plan.titleRow < s.unassignedTitleRow);
});

test('travelTemplate — công thức tổng kết trỏ đúng tab dữ liệu', () => {
  const tpl = travelTemplate('ĐÀ LẠT');
  const flat = tpl.summary.rows.flat().join('\n');
  assert.match(flat, /'DU LỊCH ĐÀ LẠT'!C2:C/);
  assert.match(flat, /SUMIF\('DU LỊCH ĐÀ LẠT'!E:E;A20;/);
  assert.match(flat, /SUMIF\('DU LỊCH ĐÀ LẠT'!D:D;TRUE;/);
  assert.match(flat, /SUMIF\('DU LỊCH ĐÀ LẠT'!E:E;A20;/);
  assert.match(flat, /=SUM\(B20:B26\)/);
  assert.match(flat, /SUM\(C20:C26\)/);
  assert.match(flat, /=SUM\(C29:C30\)/);
  assert.match(flat, /=B14/);
  assert.match(flat, /=B27-C27/);
  assert.ok(flat.includes('=SUMIF($E$37:$E$60;A20;$F$37:$F$60)'));
  assert.doesNotMatch(flat, /^=C\d+-B\d+$/m);   // không còn chiều cũ Thực tế - Dự kiến
  assert.match(flat, /IF\(SUM\(C20:C26\)<>B14/);
  assert.match(flat, /COUNTIFS\(/);
  assert.match(flat, /khoản chưa phân nhóm/);
  assert.match(flat, /IF\(B27<>B13/);
  assert.match(flat, /IF\(C31=B14/);
  assert.match(flat, /SUMPRODUCT\(/);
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
