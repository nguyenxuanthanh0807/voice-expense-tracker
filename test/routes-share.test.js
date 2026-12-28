// =====================================================
// TEST ROUTES — chia sẻ sổ theo từng tab (/api/share, /api/unshare)
// + kiểm tra member bị giới hạn không đọc/ghi được sổ khác
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, fake, fixtures, sessionCookie, lastLog
} = require('../test-support/route-harness');

setupRouteTests();

const FRIEND = 'ban@gmail.com';

function shareBody(over) {
  return Object.assign({
    sheetId: fixtures.TEST_GID,
    email: FRIEND,
    name: 'Bạn'
  }, over || {});
}

function setAllowed(email, value) {
  const grid = fake.sheet(fixtures.USERS_TITLE).grid;
  const idx = grid.findIndex(r => String((r || [])[0] || '').trim() === email);
  if (idx >= 0) fake.setCell(fixtures.USERS_TITLE, idx, 5, value);
}

test('POST /api/share — owner chia sẻ sổ du lịch: thêm Người Dùng + cấp cả tab TỔNG KẾT', async () => {
  fake.load(fixtures.workbookWithTravelTemplate());
  const r = await api('POST', '/api/share', shareBody({
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID
  }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.created, true);
  assert.strictEqual(r.json.sheetId, fixtures.TRAVEL_GOLDEN_DATA_GID);
  assert.match(r.json.url, new RegExp(`/dashboard\\?sheetId=${fixtures.TRAVEL_GOLDEN_DATA_GID}`));
  assert.deepStrictEqual(
    r.json.sheets.map(s => s.sheetId),
    [fixtures.TRAVEL_GOLDEN_DATA_GID, fixtures.TRAVEL_GOLDEN_SUMMARY_GID]
  );
  const grid = fake.sheet(fixtures.USERS_TITLE).grid;
  const row = grid.find(x => (x || [])[0] === FRIEND);
  assert.ok(row, 'phải thêm dòng vào tab Người Dùng');
  assert.strictEqual(row[2], 'member');
  assert.strictEqual(row[3], 'hoạt động');
  assert.strictEqual(row[5], `${fixtures.TRAVEL_GOLDEN_DATA_GID},${fixtures.TRAVEL_GOLDEN_SUMMARY_GID}`);
  assert.strictEqual(lastLog()[3], 'chia sẻ');
});

test('member được chia sẻ chỉ thấy đúng sổ đó; gid khác bị 403 ở mọi API', async () => {
  fake.load(fixtures.workbookWithTravelTemplate());
  await api('POST', '/api/share', shareBody({ sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID }));
  const cookie = sessionCookie(FRIEND);

  const sheets = await api('GET', '/api/sheets', null, { cookie });
  assert.strictEqual(sheets.status, 200);
  const ids = sheets.json.sheets.map(s => s.sheetId);
  assert.deepStrictEqual(ids, [fixtures.TRAVEL_GOLDEN_DATA_GID, fixtures.TRAVEL_GOLDEN_SUMMARY_GID]);
  assert.ok(!ids.includes(fixtures.TEST_GID), 'không thấy tab của khách');
  assert.strictEqual(sheets.json.defaultSheetId, fixtures.TRAVEL_GOLDEN_DATA_GID);

  const own = await page(`/dashboard?sheetId=${fixtures.TRAVEL_GOLDEN_DATA_GID}`, { cookie });
  assert.strictEqual(own.status, 200);
  assert.match(own.text, /DU LỊCH ĐÀ LẠT/);
  assert.ok(!/Bản sao của THÁNG 12/.test(own.text), 'không lộ tab khác trong ô chọn');

  // Mở thẳng link tab khác → chuyển về dashboard + báo chưa được chia sẻ
  const other = await page(`/dashboard?sheetId=${fixtures.TEST_GID}`, { cookie });
  assert.strictEqual(other.status, 200);
  assert.match(other.text, /chưa được chia sẻ/);

  const submitOther = await api('POST', '/api/submit-expense', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4,
    date: '04/12/2026', note: 'x', amount: 1000
  }, { cookie });
  assert.strictEqual(submitOther.status, 403);
  assert.match(submitOther.json.error, /chưa được chia sẻ/);

  const payerOther = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4, payer: true
  }, { cookie });
  assert.strictEqual(payerOther.status, 403);

  const catOther = await api('POST', '/api/set-category', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4, category: 'Ăn uống'
  }, { cookie });
  assert.strictEqual(catOther.status, 403);

  const editOther = await api('POST', '/api/edit-entry', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4,
    date: '04/12/2026', note: 'x', amount: 1000, payer: 'em'
  }, { cookie });
  assert.strictEqual(editOther.status, 403);

  const clearOther = await api('POST', '/api/clear-entry', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4
  }, { cookie });
  assert.strictEqual(clearOther.status, 403);

  const histOther = await api('GET', `/api/history/x?sheetId=${fixtures.TEST_GID}`, null, { cookie });
  assert.strictEqual(histOther.status, 403);

  const statsOther = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}`, null, { cookie });
  assert.strictEqual(statsOther.status, 403);

  const adviceOther = await api('GET', `/api/advice?sheetId=${fixtures.TEST_GID}`, null, { cookie });
  assert.strictEqual(adviceOther.status, 403);

  const submitOwn = await api('POST', '/api/submit-expense', {
    sheetId: fixtures.TRAVEL_GOLDEN_DATA_GID, date: '18/12/2026', note: 'Cà phê', amount: 30000
  }, { cookie });
  assert.strictEqual(submitOwn.status, 200);
  assert.strictEqual(submitOwn.json.success, true);
});

test('POST /api/share — member bị 403, email sai 400, tab tổng kết 400', async () => {
  const member = await api('POST', '/api/share', shareBody(), {
    cookie: sessionCookie(fixtures.MEMBER)
  });
  assert.strictEqual(member.status, 403);

  const badEmail = await api('POST', '/api/share', shareBody({ email: 'khong-phai-email' }));
  assert.strictEqual(badEmail.status, 400);

  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const summary = await api('POST', '/api/share', shareBody({ sheetId: fixtures.SUMMARY_GID }));
  assert.strictEqual(summary.status, 400);
  assert.match(summary.json.error, /tab dữ liệu/);
});

test('POST /api/share — user cũ (cột F trống) chỉ cần gửi link, không tự thu hẹp quyền', async () => {
  const r = await api('POST', '/api/share', shareBody({ email: fixtures.MEMBER }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.alreadyAll, true);
  assert.strictEqual(String(fake.cell(fixtures.USERS_TITLE, 2, 5) || ''), '');
});

test('POST /api/share — user đã bị giới hạn thì cộng thêm gid sổ mới', async () => {
  setAllowed(fixtures.MEMBER, '111');
  const r = await api('POST', '/api/share', shareBody({ email: fixtures.MEMBER }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.updated, true);
  assert.strictEqual(fake.cell(fixtures.USERS_TITLE, 2, 5), `111,${fixtures.TEST_GID}`);
});

test('GET /api/share — owner xem danh sách đã chia sẻ; member bị 403', async () => {
  await api('POST', '/api/share', shareBody());
  const info = await api('GET', `/api/share?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(info.status, 200);
  assert.ok(info.json.users.some(u => u.email === FRIEND));
  assert.match(info.json.url, /\/dashboard\?sheetId=/);

  const forbidden = await api('GET', `/api/share?sheetId=${fixtures.TEST_GID}`, null, {
    cookie: sessionCookie(fixtures.MEMBER)
  });
  assert.strictEqual(forbidden.status, 403);
});

test('POST /api/unshare — gỡ quyền; hết gid thì đánh dấu "-" (không còn thấy sổ nào)', async () => {
  await api('POST', '/api/share', shareBody());
  const cookie = sessionCookie(FRIEND);
  const ok = await api('GET', `/api/sheets?x=1`, null, { cookie });
  assert.ok(ok.json.sheets.some(s => s.sheetId === fixtures.TEST_GID));

  const r = await api('POST', '/api/unshare', shareBody());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.remaining, 0);
  assert.strictEqual(fake.cell(fixtures.USERS_TITLE, 3, 5), '-');
  assert.strictEqual(lastLog()[3], 'thu hồi chia sẻ');

  const after = await api('GET', '/api/sheets', null, { cookie });
  assert.strictEqual(after.status, 200);
  assert.deepStrictEqual(after.json.sheets, []);
  assert.strictEqual(after.json.defaultSheetId, null);

  const dash = await page(`/dashboard?sheetId=${fixtures.TEST_GID}`, { cookie });
  assert.strictEqual(dash.status, 200);
  assert.match(dash.text, /chưa được chia sẻ/);

  const again = await api('POST', '/api/unshare', shareBody());
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.json.unchanged, true);
});

test('POST /api/unshare — owner/admin hoặc user toàn quyền không thu hồi lẻ được', async () => {
  const owner = await api('POST', '/api/unshare', shareBody({ email: fixtures.OWNER }));
  assert.strictEqual(owner.status, 400);
  const legacy = await api('POST', '/api/unshare', shareBody({ email: fixtures.MEMBER }));
  assert.strictEqual(legacy.status, 400);
  assert.match(legacy.json.error, /tất cả sổ/);
});
