// =====================================================
// TEST — thêm nhóm mới thì tab TỔNG KẾT <tên> cũng có dòng nhóm
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, sessionCookie, fake, fixtures, app
} = require('../test-support/route-harness');
const {
  shiftFormulaRow, scanSummary, buildNewCategoryValues, extendTotalFormulas,
  syncMissingCategories, findCategoryRows, findReusableRow
} = require('../src/travel-summary');

setupRouteTests();

const DATA = fixtures.TRAVEL_GOLDEN_DATA_TITLE;
const SUM = fixtures.TRAVEL_GOLDEN_SUMMARY_TITLE;

function seedTravelValidations() {
  fake.setValidation(DATA, 1, 4, {
    condition: {
      type: 'ONE_OF_LIST',
      values: ['Ăn uống', 'Di chuyển'].map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
  fake.setValidation(SUM, 5, 11, {
    condition: {
      type: 'ONE_OF_LIST',
      values: ['Ăn uống', 'Di chuyển'].map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
}

function loadTravel() {
  fake.load(fixtures.workbookWithTravelTemplate());
  seedTravelValidations();
}

test('shiftFormulaRow — dịch số dòng, giữ vùng tuyệt đối', () => {
  assert.strictEqual(
    shiftFormulaRow('=SUMIF($L$6:$L$35;A14;$M$6:$M$35)', 14, 21),
    '=SUMIF($L$6:$L$35;A21;$M$6:$M$35)'
  );
  assert.strictEqual(shiftFormulaRow('=B14-C14', 14, 21), '=B21-C21');
});

test('scanSummary — tìm bảng THEO NHÓM + khối KẾ HOẠCH CHI TIẾT', () => {
  const rows = fixtures.travelTemplateSheets()[1].rows;
  const s = scanSummary(rows);
  assert.strictEqual(s.catHeaderRow, 13);
  assert.strictEqual(s.catFirstRow, 14);
  assert.strictEqual(s.totalRow, 21);
  assert.strictEqual(s.lastCatFormulaRow, 14);
  assert.strictEqual(s.planHeaderRow, 5);
  assert.strictEqual(s.planFirstRow, 6);
  assert.strictEqual(s.planLastRow, 35);
  assert.strictEqual(s.planCatCol, 11);
});

test('buildNewCategoryValues + extendTotalFormulas', () => {
  const rows = fixtures.travelTemplateSheets()[1].rows;
  const s = scanSummary(rows);
  const added = buildNewCategoryValues(s, rows, 'Test');
  assert.strictEqual(added.row, 21);
  assert.strictEqual(added.values[0], 'Test');
  assert.strictEqual(added.values[1], '=SUMIF($L$6:$L$36;A21;$M$6:$M$36)');
  assert.strictEqual(added.values[2], `=SUMIF('${DATA}'!E:E;A21;'${DATA}'!C:C)`);
  assert.strictEqual(added.values[3], '=B21-C21');
  const total = extendTotalFormulas(s, rows, 22);
  assert.strictEqual(total[0], 'Tổng cộng');
  assert.strictEqual(total[1], '=SUM(B14:B21)');
  assert.strictEqual(total[2], '=E5');
  assert.strictEqual(total[3], '=B22-C22');
});

test('findCategoryRows — tìm dòng nhóm cần bỏ trong bảng THEO NHÓM', () => {
  const rows = fixtures.travelTemplateSheets()[1].rows.map(r => r.slice());
  const s = scanSummary(rows);
  rows[13][0] = 'Thuê xe';
  rows[14][0] = 'Test';
  const found = findCategoryRows(s, rows, ['test', 'Không có']);
  assert.deepStrictEqual(found, [{ row: 15, name: 'Test' }]);
  assert.deepStrictEqual(findCategoryRows(s, rows, []), []);
});

test('findReusableRow — dòng ngay trên Tổng cộng còn trống thì dùng lại', () => {
  const rows = fixtures.travelTemplateSheets()[1].rows.map(r => r.slice());
  const s = scanSummary(rows);
  assert.strictEqual(findReusableRow(s, rows), 20);
  rows[19][0] = 'Thuê xe';
  assert.strictEqual(findReusableRow(s, rows), 0);
});

test('POST /api/add-category — thêm dòng nhóm vào TỔNG KẾT + dropdown kế hoạch', async () => {
  loadTravel();
  const rowsBefore = fake.sheet(SUM).grid.length;
  const r = await api('POST', '/api/add-category', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, tableKey: '0', category: 'Test'
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.added, true);
  assert.strictEqual(r.json.summary.title, SUM);
  assert.strictEqual(r.json.summary.updated, true);

  const grid = fake.sheet(SUM).grid;
  // Dòng trống ngay trên Tổng cộng (dòng 20) được điền lại, KHÔNG chèn thêm dòng
  assert.strictEqual(grid.length, rowsBefore);
  assert.strictEqual(grid[19][0], 'Test');
  assert.strictEqual(grid[19][1], '=SUMIF($L$6:$L$35;A20;$M$6:$M$35)');
  assert.strictEqual(grid[19][2], `=SUMIF('${DATA}'!E:E;A20;'${DATA}'!C:C)`);
  assert.strictEqual(grid[19][3], '=B20-C20');
  assert.strictEqual(grid[20][0], 'Tổng cộng');
  assert.strictEqual(grid[20][1], '=SUM(B14:B20)');
  assert.strictEqual(grid[20][3], '=B21-C21');
  const check = String(grid[20][4]);
  assert.match(check, /SUM\(C14:C20\)/);
  // Dropdown Nhóm của KẾ HOẠCH CHI TIẾT có nhóm mới, giữ nhóm cũ
  const planDv = fake.validationAt(SUM, 5, 11);
  const planNames = planDv.condition.values.map(v => v.userEnteredValue);
  assert.ok(planNames.includes('Test'));
  assert.ok(planNames.includes('Ăn uống'));
  assert.ok(fake.validationAt(SUM, 34, 11), 'dòng plan cuối cũng có dropdown mới');
  const log = fake.sheet(fixtures.LOG_TITLE).grid;
  assert.strictEqual(log[log.length - 1][3], 'thêm nhóm');
});

test('POST /api/set-category — chọn nhóm chưa có trong TỔNG KẾT thì tự thêm dòng', async () => {
  loadTravel();
  fake.setValidation(DATA, 1, 4, {
    condition: {
      type: 'ONE_OF_LIST',
      values: ['Ăn uống', 'Di chuyển', 'Test'].map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
  const r = await api('POST', '/api/set-category', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, tableKey: '0', row: 2, category: 'Test'
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(DATA, 1, 4), 'Test');
  const grid = fake.sheet(SUM).grid;
  assert.strictEqual(grid[19][0], 'Test');
  assert.strictEqual(grid[20][0], 'Tổng cộng');
  assert.strictEqual(grid[20][1], '=SUM(B14:B20)');
  const planDv = fake.validationAt(SUM, 5, 11);
  assert.ok(planDv.condition.values.map(v => v.userEnteredValue).includes('Test'));
});

test('syncMissingCategories — thêm mọi nhóm có trong dropdown dữ liệu mà tổng kết còn thiếu', async () => {
  loadTravel();
  fake.setValidation(DATA, 1, 4, {
    condition: {
      type: 'ONE_OF_LIST',
      values: ['Ăn uống', 'Di chuyển', 'Test'].map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
  const meta = await app.getSpreadsheetMeta(fake.client, { fresh: true });
  const res = await syncMissingCategories(fake.client, meta, 'fake-spreadsheet', DATA, 4);
  // Fixture chỉ có sẵn dòng "Ăn uống" → bù "Di chuyển" (điền dòng trống 20),
  // rồi "Test" (hết dòng trống ngay trên Tổng cộng → chèn dòng 21)
  assert.deepStrictEqual(res.added, ['Di chuyển', 'Test']);
  assert.strictEqual(fake.sheet(SUM).grid[19][0], 'Di chuyển');
  assert.strictEqual(fake.sheet(SUM).grid[20][0], 'Test');
  assert.strictEqual(fake.sheet(SUM).grid[21][0], 'Tổng cộng');
  const again = await syncMissingCategories(fake.client, meta, 'fake-spreadsheet', DATA, 4);
  assert.deepStrictEqual(again.added, []);
});

test('POST /api/add-category — chạy lại không chèn trùng dòng nhóm; member 403 không đụng tổng kết', async () => {
  loadTravel();
  await api('POST', '/api/add-category', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, tableKey: '0', category: 'Test'
  });
  const rowsAfter1 = fake.sheet(SUM).grid.length;
  const again = await api('POST', '/api/add-category', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, tableKey: '0', category: 'Test'
  });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.json.added, false);
  assert.strictEqual(again.json.summary.updated, false);
  assert.strictEqual(fake.sheet(SUM).grid.length, rowsAfter1);

  fake.load(fixtures.workbookWithTravelTemplate());
  seedTravelValidations();
  const member = await api('POST', '/api/add-category', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, tableKey: '0', category: 'Khác'
  }, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 403);
  assert.strictEqual(fake.sheet(SUM).grid[20][0], 'Tổng cộng');
});
