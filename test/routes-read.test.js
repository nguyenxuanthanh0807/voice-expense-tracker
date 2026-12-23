// =====================================================
// TEST ROUTES — đọc tab / bảng, tab ẩn, tab hệ thống
// Dùng route-harness (Sheets giả in-memory, không cần credentials).
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, rawPost, submit, goal, sessionCookie,
  loadTravelWorkbook, lastLog, rowsWithNote, fake, fixtures, app,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET, currentMonthVN
} = require('../test-support/route-harness');

setupRouteTests();

// ---------- Đọc tab / bảng ----------

test('GET /api/sheets — danh sách tab + gid mặc định + header bảo mật', async () => {
  const r = await api('GET', '/api/sheets');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.defaultSheetId, fixtures.TEST_GID);
  assert.ok(r.json.sheets.some(s => s.sheetId === fixtures.TEST_GID));
  assert.ok(r.json.sheets.some(s => s.title === fixtures.USERS_TITLE));
  assert.ok(r.headers.get('content-security-policy'));
  assert.strictEqual(r.headers.get('x-content-type-options'), 'nosniff');
});

test('GET /api/health — 200 khi đọc được Sheet, không lộ dữ liệu nội bộ', async () => {
  const r = await api('GET', '/api/health', null, { cookie: false });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.ok, true);
  assert.match(r.json.version, /^v\d+\.\d+\.\d+/);
  assert.strictEqual(r.json.sheet.reachable, true);
  assert.ok(r.json.sheet.tabs > 0);
  assert.ok(r.json.sheet.monthTab && typeof r.json.sheet.monthTab.ok === 'boolean');
  assert.match(String(r.json.sheet.monthTab.expected || ''), /^\d{4}-\d{2}$/);
  assert.ok(r.json.features && typeof r.json.features.stt === 'boolean');

  const raw = JSON.stringify(r.json);
  assert.ok(!raw.includes('client_email'), 'không được lộ email service account');
  assert.ok(!raw.includes('fake-spreadsheet'), 'không được lộ spreadsheet id');
});

test('GET /api/health — 503 khi không đọc được Sheet', async () => {
  fake.forceError(new Error('Google API tạm lỗi'));
  const r = await api('GET', '/api/health', null, { cookie: false });
  assert.strictEqual(r.status, 503);
  assert.strictEqual(r.json.ok, false);
  assert.strictEqual(r.json.sheet.reachable, false);
});

test('GET /api/stats — lỗi 500 ở production không lộ chi tiết, có requestId', async () => {
  const old = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  fake.forceError(new Error('Google API: range A1:J chi tiết nội bộ'));
  try {
    const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}`);
    assert.strictEqual(r.status, 500);
    assert.ok(r.json.requestId, 'phải trả requestId để tra log');
    assert.strictEqual(r.json.requestId, r.headers.get('x-request-id'));
    assert.strictEqual(r.json.detail, undefined);
    assert.ok(!JSON.stringify(r.json).includes('chi tiết nội bộ'));
  } finally {
    process.env.NODE_ENV = old;
  }
});

test('GET /api/stats — lỗi 500 ở môi trường dev vẫn kèm detail để gỡ lỗi', async () => {
  fake.forceError(new Error('Google API: range A1:J chi tiết nội bộ'));
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 500);
  assert.ok(r.json.requestId);
  assert.match(String(r.json.detail), /chi tiết nội bộ/);
});

test('GET /api/sheets + /api/stats — tab tháng trả month, stats lấy đúng tháng', async () => {
  const wb = fixtures.workbook();
  wb[0].title = 'THÁNG 1-2027';
  fake.load(wb);
  app.invalidateUsersCache();

  const sheets = await api('GET', '/api/sheets');
  const sh = sheets.json.sheets.find(s => s.title === 'THÁNG 1-2027');
  assert.ok(sh);
  assert.strictEqual(sh.month, '2027-01');

  const stats = await api('GET',
    `/api/stats?sheetId=${fixtures.TEST_GID}&tableKey=${fixtures.TABLE_NAME}`);
  assert.strictEqual(stats.status, 200);
  assert.strictEqual(stats.json.month, '2027-01');
});

test('GET /api/tables — nhận đúng bảng chi phí trong tab', async () => {
  const r = await api('GET', `/api/tables?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.sheetTitle, fixtures.TEST_TITLE);

  const t = r.json.tables.find(x => x.key === fixtures.TABLE_NAME);
  assert.ok(t, 'phải nhận ra bảng ' + fixtures.TABLE_NAME);
  assert.strictEqual(t.kind, 'expense');
  assert.strictEqual(t.dateCol, 0);
  assert.strictEqual(t.noteCol, 5);
  assert.strictEqual(t.amountCol, 6);
  assert.strictEqual(r.json.latestMonth, '2026-12');
});

test('GET /api/tables — tab du lịch trả latestMonth = tháng có khoản chi mới nhất', async () => {
  loadTravelWorkbook();
  const r = await api('GET', `/api/tables?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.latestMonth, '2026-12');
});

test('GET /api/tables — tab hệ thống không có bảng chi tiêu', async () => {
  const r = await api('GET', `/api/tables?sheetId=${fixtures.USERS_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.sheetTitle, fixtures.USERS_TITLE);
  assert.deepStrictEqual(r.json.tables, []);
});

test('GET /api/tables — sheetId lạ thì 400, không đọc nhầm tab', async () => {
  const r = await api('GET', '/api/tables?sheetId=999999');
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
});

test('GET /api/tables — tab TỔNG KẾT chỉ đọc, không trả bảng', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const r = await api('GET', `/api/tables?sheetId=${fixtures.SUMMARY_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.sheetTitle, fixtures.SUMMARY_TITLE);
  assert.strictEqual(r.json.readOnly, true);
  assert.deepStrictEqual(r.json.tables, []);
});

test('GET /api/sheets — ẩn tab backup, tab Thử chỉ đọc', async () => {
  const wb = fixtures.workbook();
  wb[0].title = 'Thử';
  wb.push({ sheetId: 999, title: 'TỔNG KẾT BACKUP TEST', rows: [] });
  fake.load(wb);
  app.invalidateUsersCache();

  const r = await api('GET', '/api/sheets');
  assert.strictEqual(r.status, 200);
  assert.ok(!r.json.sheets.some(s => s.title === 'TỔNG KẾT BACKUP TEST'));
  const thu = r.json.sheets.find(s => s.title === 'Thử');
  assert.ok(thu);
  assert.strictEqual(thu.readOnly, true);
});

test('GET /api/sheets — bỏ tab đang ẨN trong Google Sheets, không bỏ tab đang hiện', async () => {
  const wb = fixtures.workbook();
  wb.push({ sheetId: 888, title: 'THÁNG 11-2026', rows: [], hidden: true });
  wb.push({ sheetId: 889, title: 'THÁNG 10-2026', rows: [] });
  fake.load(wb);
  app.invalidateUsersCache();

  const r = await api('GET', '/api/sheets');
  assert.strictEqual(r.status, 200);
  assert.ok(!r.json.sheets.some(s => s.sheetId === 888), 'tab ẩn phải bị bỏ');
  assert.ok(r.json.sheets.some(s => s.sheetId === 889), 'tab hiện vẫn phải có');
  assert.strictEqual(r.json.defaultSheetId, fixtures.TEST_GID);
});

test('GET /dashboard — không render tab đang ẩn trong ô chọn Sheet', async () => {
  const wb = fixtures.workbook();
  wb.push({ sheetId: 888, title: 'THÁNG 11-2026', rows: [], hidden: true });
  fake.load(wb);
  app.invalidateUsersCache();

  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.ok(!r.text.includes('THÁNG 11-2026'));
  assert.ok(!r.text.includes('value="888"'));
});

test('GET /dashboard — lỗi đọc Sheet hiện thông báo thân thiện + nút Thử lại', async () => {
  fake.forceError(new Error('sheet down'));
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.ok(r.text.includes('Không đọc được dữ liệu từ Google Sheet'));
  assert.ok(r.text.includes('Thử lại'));
  assert.ok(!r.text.includes('sheet down'), 'không lộ lỗi kỹ thuật');
});

test('POST /api/submit-expense — sheetId của tab đang ẩn bị chặn (không ghi)', async () => {
  const wb = fixtures.workbook();
  wb.push({
    sheetId: 888, title: 'TAB ẨN', rows: fixtures.defaultRows(),
    tables: [fixtures.tableMeta(5)], hidden: true
  });
  fake.load(wb);

  const r = await api('POST', '/api/submit-expense', submit({ sheetId: 888 }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
  assert.strictEqual(fake.cell('TAB ẨN', 3, 6), 20000); // dòng cũ không bị đụng
});

test('POST /api/set-payer — tab đang ẩn bị chặn', async () => {
  const wb = fixtures.workbook();
  wb.push({
    sheetId: 888, title: 'TAB ẨN', rows: fixtures.defaultRows(),
    tables: [fixtures.tableMeta(5)], hidden: true
  });
  fake.load(wb);

  const r = await api('POST', '/api/set-payer', {
    sheetId: 888, tableKey: fixtures.TABLE_NAME, row: 4, payer: true
  });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
});

test('tài khoản trong tab Người Dùng đang ẩn vẫn đăng nhập được', async () => {
  // Tab hệ thống bị ẩn vẫn phải hoạt động (tránh khoá oan cả nhà).
  const wb = fixtures.workbook();
  wb.find(s => s.sheetId === fixtures.USERS_GID).hidden = true;
  fake.load(wb);
  app.invalidateUsersCache();

  const r = await api('GET', '/api/auth/me',
    null, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.user.email, fixtures.MEMBER);
});

test('GET /api/sheets — đánh dấu readOnly cho tab tổng hợp', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const r = await api('GET', '/api/sheets');
  assert.strictEqual(r.status, 200);
  const summary = r.json.sheets.find(s => s.sheetId === fixtures.SUMMARY_GID);
  assert.ok(summary);
  assert.strictEqual(summary.readOnly, true);
  const data = r.json.sheets.find(s => s.sheetId === fixtures.TEST_GID);
  assert.strictEqual(data.readOnly, false);
});

test('GET /api/tables — chưa đăng nhập thì 401', async () => {
  const r = await api('GET', '/api/tables', null, { cookie: false });
  assert.strictEqual(r.status, 401);
  assert.match(r.json.error, /Chưa đăng nhập/);
});

test('POST /api/submit-expense — tab lệch tháng bị chặn, forceMonth mới ghi', async () => {
  const wb = fixtures.workbook();
  wb[0].title = 'THÁNG 12-2026';
  fake.load(wb);
  app.invalidateUsersCache();

  const blocked = await api('POST', '/api/submit-expense',
    submit({ date: '1/1/2027 10:00' }));
  assert.strictEqual(blocked.status, 409);
  assert.strictEqual(blocked.json.monthMismatch, true);
  assert.match(blocked.json.error, /Tháng 12\/2026/);
  assert.match(blocked.json.error, /Tháng 1\/2027/);

  const forced = await api('POST', '/api/submit-expense',
    submit({ date: '1/1/2027 10:00', forceMonth: true }));
  assert.strictEqual(forced.status, 200);
  assert.strictEqual(forced.json.success, true);
});

/** Tab tháng có 2 bảng tuần (Tuần 03 + Tuần 04) để test tự chuyển/tôn trọng tuần */
