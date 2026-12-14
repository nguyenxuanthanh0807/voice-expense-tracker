const test = require('node:test');
const assert = require('node:assert');

const {
  HIDDEN_SHEET_GID, isHiddenSheet, visibleSheets, findVisibleSheet,
  visibleGid, mapSheetMeta
} = require('../src/sheet-meta');

const META = [
  { sheetId: 1, title: 'THÁNG 12', index: 0 },
  { sheetId: 2, title: 'TỔNG KẾT BACKUP', index: 1, hidden: true },
  { sheetId: 3, title: 'DU LỊCH ĐÀ LẠT', index: 2, hidden: false }
];

test('isHiddenSheet — chỉ true khi cờ hidden bật', () => {
  assert.strictEqual(isHiddenSheet(META[1]), true);
  assert.strictEqual(isHiddenSheet(META[0]), false);
  assert.strictEqual(isHiddenSheet(null), false);
});

test('visibleSheets — bỏ tab đang ẩn, giữ thứ tự', () => {
  assert.deepStrictEqual(visibleSheets(META).map(s => s.sheetId), [1, 3]);
  assert.deepStrictEqual(visibleSheets(null), []);
});

test('findVisibleSheet — không trả tab đang ẩn', () => {
  assert.strictEqual(findVisibleSheet(META, 1).title, 'THÁNG 12');
  assert.strictEqual(findVisibleSheet(META, 3).title, 'DU LỊCH ĐÀ LẠT');
  assert.strictEqual(findVisibleSheet(META, 2), null);
  assert.strictEqual(findVisibleSheet(META, 999), null);
});

test('visibleGid — tab ẩn trả HIDDEN_SHEET_GID để route báo 400', () => {
  assert.strictEqual(visibleGid(1, META), 1);
  assert.strictEqual(visibleGid(2, META), HIDDEN_SHEET_GID);
  assert.strictEqual(visibleGid(HIDDEN_SHEET_GID, META), HIDDEN_SHEET_GID);
  // gid lạ giữ nguyên — route vẫn báo "không tìm thấy tab"
  assert.strictEqual(visibleGid(999, META), 999);
});

test('mapSheetMeta — map đủ trường + cờ hidden, mặc định false', () => {
  const out = mapSheetMeta({
    sheets: [
      {
        properties: {
          sheetId: 10, title: 'THÁNG 12', index: 0, hidden: true,
          gridProperties: { rowCount: 500 }
        },
        protectedRanges: [{ range: { startRowIndex: 1 } }],
        tables: [{ name: 'TỔNG CHI TUẦN 01' }]
      },
      { properties: { sheetId: 11, title: 'DU LỊCH', index: 1 } }
    ]
  });

  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].sheetId, 10);
  assert.strictEqual(out[0].hidden, true);
  assert.strictEqual(out[0].rowCount, 500);
  assert.strictEqual(out[0].protectedRanges.length, 1);
  assert.strictEqual(out[0].tables[0].name, 'TỔNG CHI TUẦN 01');
  assert.strictEqual(out[1].hidden, false);
  assert.strictEqual(out[1].rowCount, 0);
  assert.deepStrictEqual(mapSheetMeta(null), []);
});
