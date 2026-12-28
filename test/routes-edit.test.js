// =====================================================
// TEST ROUTES — sửa khoản gần đây (/api/edit-entry)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, fake, fixtures, app, sessionCookie
} = require('../test-support/route-harness');

setupRouteTests();

function nowVN() {
  return `${app.getTodayVN()} ${app.getTimeVN()}`;
}

function prepareRecentRow() {
  const now = nowVN();
  fake.setCell(fixtures.TEST_TITLE, 3, 0, now); // dòng 4 (1-based) trong fixture
  return now;
}

test('POST /api/edit-entry — sửa số tiền + ai trả, ghi NHẬT KÝ', async () => {
  const now = prepareRecentRow();
  const r = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    date: now,
    note: 'Xăng',
    amount: 25000,
    payer: 'anh',
    expected: { date: now, note: 'Xăng', amount: 20000 }
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 6), 25000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 7), true);
  const log = fake.sheet(fixtures.LOG_TITLE).grid;
  assert.strictEqual(log[log.length - 1][3], 'sửa');
});

test('POST /api/edit-entry — dòng đã đổi từ lúc mở trang → 409', async () => {
  const now = prepareRecentRow();
  const r = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    date: now,
    note: 'Xăng mới',
    amount: 25000,
    payer: 'em',
    expected: { date: now, note: 'Xăng', amount: 99999 }
  });
  assert.strictEqual(r.status, 409);
  assert.match(r.json.error, /vừa thay đổi/);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), 'Xăng');
});

test('POST /api/edit-entry — owner sửa được dòng cũ (quá 30 phút)', async () => {
  const r = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    date: '04/12/2026 15:34',
    note: 'Xăng',
    amount: 30000,
    payer: 'anh',
    expected: { date: '04/12/2026 15:34', note: 'Xăng', amount: 20000 }
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 6), 30000);
});

test('POST /api/edit-entry — member sửa dòng quá 30 phút bị chặn (403)', async () => {
  const r = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    date: '04/12/2026 15:34',
    note: 'Xăng',
    amount: 25000,
    payer: 'em',
    expected: { date: '04/12/2026 15:34', note: 'Xăng', amount: 20000 }
  }, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 403);
  assert.match(r.json.error, /30 phút/);
});

test('POST /api/edit-entry — member sửa được dòng trong 30 phút', async () => {
  const now = prepareRecentRow();
  const r = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    date: now,
    note: 'Xăng',
    amount: 26000,
    payer: 'em',
    expected: { date: now, note: 'Xăng', amount: 20000 }
  }, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 6), 26000);
});

test('POST /api/edit-entry — ô bảo vệ thì chặn (403), dòng tổng/ngoài vùng 400', async () => {
  const wb = fixtures.workbook({ protectDate: true });
  wb[0].rows[3][0] = nowVN();
  fake.load(wb);
  app.invalidateUsersCache();
  const now = wb[0].rows[3][0];
  const protectedRes = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4,
    date: '18/12/2026 10:00', note: 'Xăng', amount: 20000, payer: 'em',
    expected: { date: now, note: 'Xăng', amount: 20000 }
  });
  assert.strictEqual(protectedRes.status, 403);
  assert.match(protectedRes.json.error, /bảo vệ/);

  fake.load(fixtures.workbook());
  const totalRow = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 6,
    date: nowVN(), note: 'x', amount: 1000, payer: 'em'
  });
  assert.strictEqual(totalRow.status, 400);
});

test('POST /api/edit-entry — chưa đăng nhập 401', async () => {
  const r = await api('POST', '/api/edit-entry', { row: 4 }, { cookie: false });
  assert.strictEqual(r.status, 401);
});

test('GET /dashboard — owner luôn thấy nút sửa (kể cả dòng cũ), modal sửa, hướng dẫn, lọc lịch sử', async () => {
  // fixture: dòng 4 ngày 04/12/2026 (cũ hơn 30 phút) → owner vẫn thấy nút bút chì
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /id="editModal"/);
  assert.match(r.text, /id="helpModal"/);
  assert.match(r.text, /id="historyFilterPayer"/);
  assert.match(r.text, /id="historyFilterDate"/);
  assert.match(r.text, /onclick="openEditEntry\(this\)"/);
  assert.match(r.text, /onclick="openClearEntry\(this\)"/);
});

test('GET /dashboard — member không thấy nút sửa dòng cũ (vẫn thấy nút sửa dòng gần đây)', async () => {
  const old = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(old.status, 200);
  assert.ok(!/onclick="openEditEntry\(this\)"/.test(old.text));

  prepareRecentRow();
  const recent = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(recent.status, 200);
  assert.match(recent.text, /onclick="openEditEntry\(this\)"/);
});
