// =====================================================
// TEST ROUTES — xoá NỘI DUNG dòng (/api/clear-entry, giữ dòng trống)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, submit, sessionCookie, lastLog, fake, fixtures,
  HIGHLIGHT_COLOR, NO_FILL_COLOR
} = require('../test-support/route-harness');

setupRouteTests();

function clearBody(over) {
  return Object.assign({
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4
  }, over || {});
}

test('POST /api/clear-entry — owner xoá nội dung dòng, giữ dòng và công thức', async () => {
  fake.load(fixtures.workbook());
  fake.setCell(fixtures.TEST_TITLE, 3, 1, '=IF(H4=TRUE;G4;"0")');

  const r = await api('POST', '/api/clear-entry', clearBody());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.clearedRow, 4);

  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 0), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 6), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 7), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 1), '=IF(H4=TRUE;G4;"0")');
  assert.strictEqual(fake.sheet(fixtures.TEST_TITLE).grid.length, 6);
  assert.ok(!fake.getState().batchLog.some(q => q.deleteDimension));
  assert.strictEqual(lastLog()[3], 'xoá nội dung dòng');
});

test('POST /api/clear-entry — editor (member) bị 403', async () => {
  fake.load(fixtures.workbook());
  const r = await api('POST', '/api/clear-entry', clearBody(),
    { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 403);
  assert.match(r.json.error, /chủ sổ|quản trị/);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), 'Xăng');
});

test('POST /api/clear-entry — chưa đăng nhập 401', async () => {
  const r = await api('POST', '/api/clear-entry', clearBody(), { cookie: false });
  assert.strictEqual(r.status, 401);
});

test('POST /api/clear-entry — tab chỉ đọc 400', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const r = await api('POST', '/api/clear-entry', clearBody({
    sheetId: fixtures.SUMMARY_GID, tableKey: 'x', row: 4
  }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
});

test('POST /api/clear-entry — dòng tiêu đề / dòng tổng / ngoài bảng bị 400', async () => {
  fake.load(fixtures.workbook());
  for (const row of [3, 6, 99]) {
    const r = await api('POST', '/api/clear-entry', clearBody({ row }));
    assert.strictEqual(r.status, 400, `row ${row}`);
    assert.match(r.json.error, /ngoài vùng dữ liệu|dòng tổng/);
  }
});

test('POST /api/clear-entry — cột bảo vệ được giữ nguyên, không lỗi', async () => {
  fake.load(fixtures.workbook({ protectDate: true }));
  const r = await api('POST', '/api/clear-entry', clearBody());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 0), '04/12/2026 15:34');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 6), '');
});

test('POST /api/clear-entry — dòng đã trống thì trả unchanged', async () => {
  fake.load(fixtures.workbook());
  await api('POST', '/api/clear-entry', clearBody());
  const r = await api('POST', '/api/clear-entry', clearBody());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.unchanged, true);
});

test('POST /api/clear-entry — gắn lại checkbox "Ai Chi" sau khi xoá (values.clear có thể mất validation)', async () => {
  fake.load(fixtures.workbook());
  const r = await api('POST', '/api/clear-entry', clearBody());
  assert.strictEqual(r.status, 200);
  const dvs = fake.getState().batchLog
    .filter(q => q.setDataValidation)
    .map(q => q.setDataValidation);
  const payer = dvs.find(d => d.range.startRowIndex === 3 && d.range.startColumnIndex === 7);
  assert.ok(payer, 'phải gắn lại checkbox cột Ai Chi');
  assert.strictEqual(payer.rule.condition.type, 'BOOLEAN');
});

test('POST /api/clear-entry — tab du lịch: gắn lại checkbox + dropdown Nhóm', async () => {
  require('../test-support/route-harness').loadTravelWorkbook();
  const r = await api('POST', '/api/clear-entry', clearBody({
    tableKey: '0', row: 2
  }));
  assert.strictEqual(r.status, 200);
  const dvs = fake.getState().batchLog
    .filter(q => q.setDataValidation)
    .map(q => q.setDataValidation);
  const payer = dvs.find(d => d.range.startRowIndex === 1 && d.range.startColumnIndex === 3);
  const cat = dvs.find(d => d.range.startRowIndex === 1 && d.range.startColumnIndex === 4);
  assert.ok(payer && payer.rule.condition.type === 'BOOLEAN', 'phải gắn lại checkbox Ai Chi');
  assert.ok(cat && cat.rule.condition.type === 'ONE_OF_LIST', 'phải gắn lại dropdown Nhóm');
});

test('POST /api/clear-entry — xoá dòng vừa ghi: khôi phục nền, giữ công thức', async () => {
  fake.load(fixtures.workbook());
  const s = await api('POST', '/api/submit-expense', submit({ note: 'mì cay', amount: 50000 }));
  assert.strictEqual(s.status, 200);
  const row = s.json.insertedRow;
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, row - 1, 0), HIGHLIGHT_COLOR);

  const r = await api('POST', '/api/clear-entry', clearBody({ row }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 5), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 6), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 1), '=IF(H5=TRUE;G5;"0")');
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, row - 1, 0), NO_FILL_COLOR);
});

test('GET /dashboard — owner thấy nút xoá nội dung + modal, member thì không', async () => {
  fake.load(fixtures.workbook());
  const owner = await page('/dashboard');
  assert.strictEqual(owner.status, 200);
  assert.match(owner.text, /class="edit-entry-btn clear-entry-btn"/);
  assert.match(owner.text, /id="clearModal"/);
  assert.match(owner.text, /\/js\/ui-clear\.js\?v=1/);

  const member = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 200);
  assert.ok(!/openClearEntry\(this\)/.test(member.text));
});
