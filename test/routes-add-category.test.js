// =====================================================
// TEST ROUTES — thêm nhóm mới vào cột "Nhóm" (/api/add-category)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, sessionCookie, loadTravelWorkbook,
  fake, fixtures, app
} = require('../test-support/route-harness');

setupRouteTests();

function seedCategoryValidation(values) {
  fake.setValidation(fixtures.TEST_TITLE, 1, 4, {
    condition: {
      type: 'ONE_OF_LIST',
      values: values.map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
}

test('POST /api/add-category — owner thêm nhóm mới vào dropdown cột Nhóm + ghi NHẬT KÝ', async () => {
  loadTravelWorkbook();
  seedCategoryValidation(['Ăn uống', 'Di chuyển']);
  const r = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: 'Cà phê'
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.added, true);
  assert.strictEqual(r.json.category, 'Cà phê');
  assert.ok(r.json.options.includes('Cà phê'));
  const dv = fake.validationAt(fixtures.TEST_TITLE, 1, 4);
  const names = dv.condition.values.map(v => v.userEnteredValue);
  assert.deepStrictEqual(names, ['Ăn uống', 'Di chuyển', 'Cà phê']);
  assert.strictEqual(dv.showCustomUi, true);
  // Áp cho cả cột để dòng chèn sau này cũng có nhóm mới
  assert.ok(fake.validationAt(fixtures.TEST_TITLE, 50, 4));
  const log = fake.sheet(fixtures.LOG_TITLE).grid;
  assert.strictEqual(log[log.length - 1][3], 'thêm nhóm');
});

test('POST /api/add-category — trùng tên (hoa/thường, NFD) thì không thêm lần 2', async () => {
  loadTravelWorkbook();
  seedCategoryValidation(['Ăn uống', 'Di chuyển']);
  const r = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: 'ăn uống'.normalize('NFD')
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.added, false);
  assert.strictEqual(r.json.category, 'Ăn uống');
  const dv = fake.validationAt(fixtures.TEST_TITLE, 1, 4);
  assert.strictEqual(dv.condition.values.length, 2);
  assert.strictEqual(fake.sheet(fixtures.LOG_TITLE).grid.length, 1);
});

test('POST /api/add-category — member 403, chưa đăng nhập 401', async () => {
  loadTravelWorkbook();
  seedCategoryValidation(['Ăn uống']);
  const m = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: 'Cà phê'
  }, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(m.status, 403);
  const anon = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: 'Cà phê'
  }, { cookie: false });
  assert.strictEqual(anon.status, 401);
  assert.strictEqual(fake.validationAt(fixtures.TEST_TITLE, 1, 4).condition.values.length, 1);
});

test('POST /api/add-category — tên rỗng 400, chưa có dropdown 400', async () => {
  loadTravelWorkbook();
  const empty = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: '   '
  });
  assert.strictEqual(empty.status, 400);

  const noRule = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: '0', category: 'Cà phê'
  });
  assert.strictEqual(noRule.status, 400);
  assert.match(noRule.json.error, /danh sách chọn/);
});

test('POST /api/add-category — bảng không có cột Nhóm / tab chỉ đọc → 400', async () => {
  fake.load(fixtures.workbook());
  app.invalidateUsersCache();
  const monthly = await api('POST', '/api/add-category', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, category: 'Cà phê'
  });
  assert.strictEqual(monthly.status, 400);
  assert.match(monthly.json.error, /cột "Nhóm"/);

  fake.load(fixtures.workbook({ withSummarySheet: true }));
  app.invalidateUsersCache();
  const ro = await api('POST', '/api/add-category', {
    sheetId: fixtures.SUMMARY_GID, tableKey: '0', category: 'Cà phê'
  });
  assert.strictEqual(ro.status, 400);
  assert.match(ro.json.error, /chỉ đọc/);
});

test('GET /dashboard — owner thấy "＋ Nhóm mới…", member không thấy', async () => {
  loadTravelWorkbook();
  const owner = await page('/dashboard');
  assert.strictEqual(owner.status, 200);
  assert.match(owner.text, /value="__new_category__"/);
  assert.match(owner.text, /CAN_MANAGE_SHEETS = true/);

  const member = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 200);
  assert.doesNotMatch(member.text, /value="__new_category__"/);
  assert.match(member.text, /CAN_MANAGE_SHEETS = false/);
});
