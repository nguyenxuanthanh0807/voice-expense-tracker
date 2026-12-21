// =====================================================
// TEST TRAVEL-MIGRATE — đọc tab cũ + đổ sang layout Đà Lạt (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const { extractTravelData, applyTravelDataEdits } = require('../src/travel-migrate');
const { travelTemplateSheets } = require('../test-support/fixtures');

function oldPhuocHaiSummary() {
  const rows = [];
  const put = (rowNo, col, value) => {
    while (rows.length < rowNo) rows.push([]);
    while (rows[rowNo - 1].length <= col) rows[rowNo - 1].push('');
    rows[rowNo - 1][col] = value;
  };
  put(3, 0, 'Chuyến đi'); put(3, 1, 'Phước hải');
  put(4, 0, 'Từ ngày'); put(4, 1, 46378);
  put(5, 0, 'Đến ngày'); put(5, 1, 46379);
  put(8, 0, 'Anh góp'); put(8, 1, 300000);
  put(9, 0, 'Em góp'); put(9, 1, 300000);
  put(10, 0, 'Quỹ góp'); put(10, 1, 400000);
  put(14, 0, 'Ngân sách dự kiến'); put(14, 1, 1000000);
  put(35, 0, 'KẾ HOẠCH CHI TIẾT');
  ['Ngày', 'Giờ', 'Hoạt động', 'Địa điểm', 'Nhóm', 'Dự kiến', 'Ai trả', 'Ghi chú']
    .forEach((h, i) => put(37, i, h));
  const plan = [
    [46378, 0.5833333333333334, 'khởi hành', 'nhà em', 'Di chuyển', 50000, '', 'xăng'],
    [46378, 0.7083333333333334, 'tới nhà thờ', 'nhà thờ song vĩnh', 'Di chuyển', 0, '', 'tham quan'],
    [46378, 0.7916666666666666, 'đi ăn ở phước hải', 'quán cũ, quên tên', 'Ăn uống', 400000, '', ''],
    [46378, 0.9166666666666666, 'checkin khách sạn', 'KS cũ', 'Lưu trú', 300000, '', ''],
    [46379, 0.5, 'checkout khách sạn', '', 'Lưu trú', 0, '', ''],
    [46379, 0.5104166666666666, 'di ăn trưa', 'tìm quán mới', 'Ăn uống', 150000, '', ''],
    [46379, 0.5416666666666666, 'dđi về', 'nhà em', 'Di chuyển', 50000, '', 'xăng']
  ];
  plan.forEach((line, i) => line.forEach((v, c) => put(38 + i, c, v)));
  put(62, 0, 'Tổng plan'); put(62, 5, '=SUM($F$38:$F$61)');
  return rows;
}

function findEdit(edits, row, col) {
  return edits.find(e => e.row === row && e.col === col);
}

test('extractTravelData — đọc đúng ngày, quỹ, ngân sách, 7 dòng plan; bỏ dòng checkbox trống', () => {
  const summary = oldPhuocHaiSummary();
  const dataValues = [
    ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
    ['', '', '', false],
    ['', '', '', false]
  ];
  const data = extractTravelData(summary, dataValues);
  assert.strictEqual(data.tripName, 'Phước hải');
  assert.strictEqual(data.inputs.tuNgay, 46378);
  assert.strictEqual(data.inputs.denNgay, 46379);
  assert.strictEqual(data.inputs.anhGop, 300000);
  assert.strictEqual(data.inputs.emGop, 300000);
  assert.strictEqual(data.inputs.quyGop, 400000);
  assert.strictEqual(data.inputs.nganSach, 1000000);
  assert.strictEqual(data.planRows.length, 7);
  assert.deepStrictEqual(data.planRows[0], [46378, 0.5833333333333334, 'khởi hành', 'nhà em', 'Di chuyển', 50000, '', 'xăng']);
  assert.deepStrictEqual(data.planRows[6], [46379, 0.5416666666666666, 'dđi về', 'nhà em', 'Di chuyển', 50000, '', 'xăng']);
  assert.deepStrictEqual(data.dataRows, []);
});

test('extractTravelData — giữ khoản chi thật nếu tab dữ liệu có dữ liệu', () => {
  const data = extractTravelData(oldPhuocHaiSummary(), [
    ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
    ['', '', '', false],
    ['11/12/2026', 'Vé xe', 1500000, true, 'Di chuyển', '']
  ]);
  assert.deepStrictEqual(data.dataRows, [
    ['11/12/2026', 'Vé xe', 1500000, true, 'Di chuyển', '']
  ]);
});

test('applyTravelDataEdits — đổ đúng ô nhập + plan vào layout Đà Lạt (H6:O35)', () => {
  const data = extractTravelData(oldPhuocHaiSummary(), []);
  const goldenSummary = travelTemplateSheets().find(s => s.title === 'TỔNG KẾT ĐÀ LẠT').rows;
  const edits = applyTravelDataEdits(goldenSummary, data);

  assert.deepStrictEqual(findEdit(edits, 3, 1), { row: 3, col: 1, value: 'Phước hải' });
  assert.deepStrictEqual(findEdit(edits, 4, 1), { row: 4, col: 1, value: 46378 });
  assert.deepStrictEqual(findEdit(edits, 5, 1), { row: 5, col: 1, value: 46379 });
  assert.deepStrictEqual(findEdit(edits, 8, 1), { row: 8, col: 1, value: 300000 });
  assert.deepStrictEqual(findEdit(edits, 9, 1), { row: 9, col: 1, value: 300000 });
  assert.deepStrictEqual(findEdit(edits, 10, 1), { row: 10, col: 1, value: 400000 });
  assert.deepStrictEqual(findEdit(edits, 4, 4), { row: 4, col: 4, value: 1000000 });

  // Plan: 7 dòng vào H6:O12 (col 7..14)
  assert.strictEqual(findEdit(edits, 6, 7).value, 46378);
  assert.strictEqual(findEdit(edits, 6, 8).value, 0.5833333333333334);
  assert.strictEqual(findEdit(edits, 6, 9).value, 'khởi hành');
  assert.strictEqual(findEdit(edits, 6, 12).value, 50000);
  assert.strictEqual(findEdit(edits, 6, 14).value, 'xăng');
  assert.strictEqual(findEdit(edits, 12, 9).value, 'dđi về');
  assert.strictEqual(findEdit(edits, 13, 7), undefined);
});

test('applyTravelDataEdits — kế hoạch quá số dòng mẫu thì báo lỗi', () => {
  const goldenSummary = travelTemplateSheets().find(s => s.title === 'TỔNG KẾT ĐÀ LẠT').rows;
  const tooMany = Array.from({ length: 31 }, () => ['', '', 'x']);
  assert.throws(
    () => applyTravelDataEdits(goldenSummary, {
      tripName: 'X', inputs: {}, planRows: tooMany
    }),
    /vượt/
  );
});
