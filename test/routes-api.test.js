// =====================================================
// TEST ROUTES / API — chạy app thật với Google Sheets GIẢ
//
// Không cần credentials, không gọi mạng, không thể chạm Sheet thật:
//   - src/sheets-client được thay bằng bản in-memory (test-support/fake-sheets.js)
//   - SPREADSHEET_ID/SHEET_GID là giá trị giả
//   - GOOGLE_APPLICATION_CREDENTIALS trỏ tới file không tồn tại (nếu thay thế thất bại → lỗi, không ghi)
//
// Nhờ vậy test được cả middleware thật: session, chống CSRF, header bảo mật,
// chặn tab hệ thống, chống ghi trùng, hoàn tác (fill/insert).
// =====================================================
'use strict';

const { test, before, after, beforeEach } = require('node:test');
const assert = require('node:assert');
const http = require('http');

// ---------- Env phải đặt TRƯỚC khi nạp server ----------
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'test-session-secret-1234567890';
process.env.UNDO_SECRET = 'test-undo-secret-1234567890';
process.env.GOOGLE_CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
process.env.OWNER_EMAIL = 'owner@test.local';
process.env.SPREADSHEET_ID = 'fake-spreadsheet';
process.env.SHEET_GID = '470002712';
process.env.GOOGLE_SERVICE_ACCOUNT_JSON = '';
process.env.GOOGLE_APPLICATION_CREDENTIALS = 'khong-ton-tai.json';
process.env.CLOUDFLARE_ACCOUNT_ID = 'test-account';
process.env.CLOUDFLARE_API_TOKEN = 'test-token';
process.env.AI_ADVICE_ENABLED = 'false';
process.env.AI_API_KEY = '';

const fake = require('../test-support/fake-sheets');
fake.install();

const fixtures = require('../test-support/fixtures');
const app = require('../server.js');
const { HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET } = require('../src/config');
const { currentMonthVN } = require('../src/stats');

let server;
let base;
let cookie;

function sessionCookie(email) {
  return 'vet_session=' + app.signSession({
    email: email || fixtures.OWNER,
    name: 'Test',
    exp: Date.now() + 60 * 60 * 1000
  });
}

async function api(method, path, body, opts = {}) {
  const headers = {};
  if (opts.cookie !== false) headers.Cookie = opts.cookie || cookie;
  if (body) headers['Content-Type'] = 'application/json';
  if (opts.origin) headers.Origin = opts.origin;

  const res = await fetch(base + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* có thể không phải JSON */ }
  return { status: res.status, headers: res.headers, json };
}

/** GET trang HTML (không phải JSON) */
async function page(path, opts = {}) {
  const headers = {};
  if (opts.cookie !== false) headers.Cookie = opts.cookie || cookie;
  const res = await fetch(base + path, { headers });
  return { status: res.status, text: await res.text(), headers: res.headers };
}

/** POST body nhị phân (dùng cho test giới hạn dung lượng audio) */
async function rawPost(path, body, opts = {}) {
  const headers = { 'Content-Type': 'application/octet-stream' };
  if (opts.cookie !== false) headers.Cookie = opts.cookie || cookie;
  const res = await fetch(base + path, { method: 'POST', headers, body });
  let json = null;
  try { json = await res.json(); } catch (e) { /* không phải JSON */ }
  return { status: res.status, json };
}

function submit(over) {
  return Object.assign({
    date: app.getTodayVN(),
    note: 'mì cay',
    amount: 50000,
    sheetId: fixtures.TEST_GID
  }, over || {});
}

function goal(over) {
  return Object.assign({
    action: 'save',
    sheetId: fixtures.TEST_GID,
    type: 'chi_tieu',
    month: '2026-12',
    amount: 50000,
    from: '01/12/2026',
    to: '31/12/2026'
  }, over || {});
}

function loadTravelWorkbook() {
  const wb = fixtures.workbook();
  wb[0].rows = [
    ['Ngày', 'Nội dung', 'Tiền chi', 'Ai chi', 'Nhóm', 'Chi tiết'],
    ['11/12/2026', 'Vé xe', 1500000, true, 'Di chuyển', '']
  ];
  wb[0].tables = [];
  fake.load(wb);
  app.invalidateUsersCache();
}

function lastLog() {
  const grid = fake.sheet(fixtures.LOG_TITLE).grid;
  return grid[grid.length - 1] || [];
}

/** Các dòng trong tab test có cột Nội dung (index 5) đúng bằng `note` */
function rowsWithNote(note) {
  return fake.sheet(fixtures.TEST_TITLE).grid
    .filter(r => String((r || [])[5] == null ? '' : r[5]).trim() === note);
}

before(async () => {
  server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
  cookie = sessionCookie();
});

after(() => new Promise(r => server.close(r)));

beforeEach(() => {
  fake.load(fixtures.workbook());
  app.invalidateUsersCache();
  app.resetSubmitRateLimit();
  if (app.resetHealthCache) app.resetHealthCache();
  if (app.resetGoalRateLimit) app.resetGoalRateLimit();
  if (app.resetSheetRateLimit) app.resetSheetRateLimit();
  if (app.resetCategoryRateLimit) app.resetCategoryRateLimit();
});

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
function weekWorkbook() {
  const H = fixtures.HEADER.slice();
  const rows = [
    ['TỔNG CHI TUẦN 03'],
    H.slice(),
    ['14/12/2026 10:00', '', 20000, '', 'Em', 'Cà phê', 20000, false],
    ['', '', '', '', '', '', '', false],
    ['TỔNG', '=SUM(B3:B4)', '=SUM(C3:C4)', '', '', '', '', ''],
    [],
    ['TỔNG CHI TUẦN 04'],
    H.slice(),
    ['', '', '', '', '', '', '', false],
    ['TỔNG', '=SUM(B9:B9)', '=SUM(C9:C9)', '', '', '', '', '']
  ];
  const meta = (name, startRowIndex, endRowIndex) => ({
    name,
    tableId: 'tbl-' + name,
    range: { startRowIndex, endRowIndex, startColumnIndex: 0, endColumnIndex: H.length },
    columnProperties: H.map((columnName, columnIndex) => ({
      columnIndex,
      columnName,
      columnType: columnIndex === 0 ? 'DATE'
        : columnIndex === 7 ? 'BOOLEAN'
          : columnIndex === 6 ? 'CURRENCY' : 'TEXT'
    }))
  });
  const wb = fixtures.workbook();
  wb[0].title = 'THÁNG 12-2026';
  wb[0].rows = rows;
  wb[0].tables = [meta('TỔNG CHI TUẦN 03', 1, 5), meta('TỔNG CHI TUẦN 04', 7, 10)];
  wb[0].protectedRanges = [];
  return wb;
}

test('POST /api/submit-expense — khách tự chọn bảng tuần thì ghi đúng bảng đó', async () => {
  fake.load(weekWorkbook());
  app.invalidateUsersCache();

  // Chọn Tuần 04, ghi ngày 15/12 (thuộc Tuần 03) → phải vào Tuần 04
  const manual = await api('POST', '/api/submit-expense', submit({
    tableKey: 'TỔNG CHI TUẦN 04', tableManual: true,
    date: '15/12/2026 12:27', note: 'Test 60k', amount: 60000
  }));
  assert.strictEqual(manual.status, 200);
  assert.strictEqual(manual.json.tableKey, 'TỔNG CHI TUẦN 04');
  assert.strictEqual(manual.json.weekAdjusted, undefined);
  assert.strictEqual(fake.cell('THÁNG 12-2026', 8, 5), 'Test 60k');
  assert.strictEqual(fake.cell('THÁNG 12-2026', 8, 6), 60000);

  // Không gửi tableManual → tự chuyển sang tuần của ngày (Tuần 03)
  fake.load(weekWorkbook());
  const auto = await api('POST', '/api/submit-expense', submit({
    tableKey: 'TỔNG CHI TUẦN 04',
    date: '15/12/2026 12:27', note: 'Test 60k', amount: 60000
  }));
  assert.strictEqual(auto.status, 200);
  assert.strictEqual(auto.json.tableKey, 'TỔNG CHI TUẦN 03');
  assert.deepStrictEqual(auto.json.weekAdjusted, { from: 4, to: 3 });
  assert.strictEqual(fake.cell('THÁNG 12-2026', 3, 6), 60000);
});

test('POST /api/submit-expense — tab copy/staging vẫn tự chọn tuần đúng tháng', async () => {
  const wb = weekWorkbook();
  wb[0].title = 'Bản sao của THÁNG 12';
  fake.load(wb);
  app.invalidateUsersCache();

  // Ngày 15/12 (thuộc Tuần 03) trên tab copy tháng 12 → tự chuyển 04 → 03
  const same = await api('POST', '/api/submit-expense', submit({
    tableKey: 'TỔNG CHI TUẦN 04',
    date: '15/12/2026 12:27', note: 'Copy đúng tháng', amount: 60000
  }));
  assert.strictEqual(same.status, 200);
  assert.strictEqual(same.json.tableKey, 'TỔNG CHI TUẦN 03');
  assert.deepStrictEqual(same.json.weekAdjusted, { from: 4, to: 3 });

  // Ngày tháng khác (1/2027) → KHÔNG tự nhảy tuần theo số tuần của tháng khác
  const wb2 = weekWorkbook();
  wb2[0].title = 'Bản sao của THÁNG 12';
  fake.load(wb2);
  const other = await api('POST', '/api/submit-expense', submit({
    tableKey: 'TỔNG CHI TUẦN 04',
    date: '15/1/2027 12:27', note: 'Copy khác tháng', amount: 60000
  }));
  assert.strictEqual(other.status, 200);
  assert.strictEqual(other.json.tableKey, 'TỔNG CHI TUẦN 04');
  assert.strictEqual(other.json.weekAdjusted, undefined);
});

test('POST /api/submit-expense — Origin lạ bị chặn (CSRF)', async () => {  const r = await api('POST', '/api/submit-expense', submit(), { origin: 'https://evil.example' });
  assert.strictEqual(r.status, 403);
  assert.match(r.json.error, /Origin/);
});

test('POST /api/submit-expense — thiếu dữ liệu thì 400', async () => {
  const r = await api('POST', '/api/submit-expense', { sheetId: fixtures.TEST_GID });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Thiếu dữ liệu/);
});

test('POST /api/submit-expense — tab hệ thống bị chặn', async () => {
  const r = await api('POST', '/api/submit-expense', submit({ sheetId: fixtures.USERS_GID }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc|hệ thống/);
});

// ---------- Ghi (fill: dùng dòng trống đã kéo công thức) ----------

test('POST /api/submit-expense — sheetId lạ bị chặn, không ghi nhầm tab', async () => {
  const before = fake.sheet(fixtures.TEST_TITLE).grid.map(r => r.slice());
  const r = await api('POST', '/api/submit-expense', submit({ sheetId: 999999 }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
  assert.deepStrictEqual(fake.sheet(fixtures.TEST_TITLE).grid, before);
});

test('POST /api/submit-expense — tab TỔNG KẾT bị chặn (chỉ đọc)', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const before = fake.sheet(fixtures.SUMMARY_TITLE).grid.map(r => r.slice());
  const r = await api('POST', '/api/submit-expense', submit({ sheetId: fixtures.SUMMARY_GID }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
  assert.deepStrictEqual(fake.sheet(fixtures.SUMMARY_TITLE).grid, before);
});

test('POST /api/submit-expense — điền dòng trống, không đè công thức', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.mode, 'fill');
  assert.strictEqual(r.json.insertedRow, 5);
  assert.deepStrictEqual(r.json.writtenCols, [0, 5, 6]);
  assert.ok(r.json.undoToken);
  assert.strictEqual(r.json.warning, null);

  // Giá trị vào đúng ô (0-based: dòng 5, cột A/F/G)
  assert.match(String(fake.cell(fixtures.TEST_TITLE, 4, 0)), /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2}/);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'mì cay');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 50000);

  // Công thức có sẵn của dòng trống không bị ghi đè
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 1), '=IF(H5=TRUE;G5;"0")');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 2), '=IF(H5=FALSE;G5;"0")');

  // Tô vàng dòng vừa ghi
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, 4, 0), HIGHLIGHT_COLOR);

  // Nhật ký ghi đúng người + nội dung + số tiền
  const log = lastLog();
  assert.strictEqual(log[1], fixtures.OWNER);
  assert.strictEqual(log[3], 'ghi');
  assert.strictEqual(log[4], fixtures.TEST_TITLE);
  assert.strictEqual(log[8], 'mì cay');
  assert.strictEqual(log[9], '50000');
  assert.strictEqual(log[10], 'điền dòng trống');
});

test('POST /api/submit-expense — ghi "Ai Chi" theo payer=anh', async () => {
  const r = await api('POST', '/api/submit-expense', submit({ payer: 'anh' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payer, 'anh');
  assert.strictEqual(r.json.mode, 'fill');
  assert.strictEqual(r.json.insertedRow, 5);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 7), true);
  assert.deepStrictEqual(r.json.writtenCols, [0, 5, 6, 7]);
});

test('POST /api/submit-expense — ghi "Ai Chi" theo payer=em', async () => {
  const r = await api('POST', '/api/submit-expense', submit({ payer: 'em' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payer, 'em');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 7), false);
});

test('NHẬT KÝ — ghi bằng appendCells, không dùng append (tránh lệch cột K–U)', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const st = fake.getState();
  assert.strictEqual(st.appends.length, 0, 'không được dùng values.append');
  assert.ok(
    st.batchLog.some(q => q.appendCells),
    'phải ghi nhật ký bằng appendCells'
  );

  const log = lastLog();
  assert.strictEqual(log.length, 11);
  assert.strictEqual(log[3], 'ghi');
  assert.strictEqual(log[9], '50000');
});

test('POST /api/submit-expense — không truyền sheetId thì dùng SHEET_GID', async () => {
  const body = submit();
  delete body.sheetId;
  const r = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.sheetTitle, fixtures.TEST_TITLE);
});

test('POST /api/submit-expense — cảnh báo khi cột tiền là TEXT', async () => {
  fake.load(fixtures.workbook({ amountType: 'TEXT' }));
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);
  assert.match(r.json.warning, /TEXT/);
});

test('POST /api/submit-expense — type=income tự chọn bảng thu nhập', async () => {
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({ type: 'income' }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.INCOME_TABLE_NAME);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 1), 50000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 6), 'mì cay');
});

test('POST /api/submit-expense — ghi đúng bảng thu nhập đang chọn dù câu không có từ khoá', async () => {
  // Ca thật: "AHA 830k" — parser mặc định expense, nhưng client gửi type theo
  // bảng thu nhập đang chọn → phải ghi vào bảng thu nhập, không đụng Tuần 01.
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({
    type: 'income',
    tableKey: fixtures.INCOME_TABLE_NAME,
    note: 'AHA 830k',
    amount: 830000
  }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.INCOME_TABLE_NAME);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 1), 830000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 10, 6), 'AHA 830k');
  // bảng chi phí không bị đụng
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 5), 'Xăng');
});

test('POST /api/submit-expense — chặn ghi nhầm loại bảng', async () => {
  fake.load(fixtures.workbookWithIncome());
  const r = await api('POST', '/api/submit-expense', submit({
    type: 'expense', tableKey: fixtures.INCOME_TABLE_NAME
  }));
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /không phải bảng chi phí/);
});

test('POST /api/submit-expense — cột ngày bị khoá thì không gửi định dạng cho ô đó', async () => {
  fake.load(fixtures.workbook({ protectDate: true }));
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const formatReqs = fake.getState().batchLog.filter(q =>
    q.repeatCell && String(q.repeatCell.fields || '').includes('numberFormat'));
  assert.strictEqual(formatReqs.length, 0);
});

test('POST /api/submit-expense — đặt numberFormat ngày cho dòng mới', async () => {
  const r = await api('POST', '/api/submit-expense', submit());
  assert.strictEqual(r.status, 200);

  const formatReqs = fake.getState().batchLog.filter(q =>
    q.repeatCell && String(q.repeatCell.fields || '').includes('numberFormat'));
  assert.ok(formatReqs.length > 0, 'phải đặt định dạng ngày');
});

// ---------- Ghi (insert: không còn dòng trống) ----------

test('POST /api/submit-expense — chèn dòng mới ngay trên dòng tổng', async () => {
  fake.load(fixtures.workbook({ template: false }));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'gửi xe', amount: 5000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'insert');
  assert.strictEqual(r.json.insertedRow, 5);

  const grid = fake.sheet(fixtures.TEST_TITLE).grid;
  assert.strictEqual(grid.length, 6);
  assert.strictEqual(grid[5][0], 'TỔNG', 'dòng tổng phải bị đẩy xuống dưới dòng mới');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), 'gửi xe');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), 5000);
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, 4, 0), HIGHLIGHT_COLOR);
  assert.strictEqual(lastLog()[10], 'chèn dòng mới');
});

// ---------- Chống ghi trùng ----------

test('POST /api/submit-expense — cùng nội dung + số tiền trong 2 phút → 409', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'cà phê', amount: 35000 }));
  assert.strictEqual(r.status, 409);
  assert.strictEqual(r.json.duplicate, true);
  assert.strictEqual(r.json.row, 4);
});

test('POST /api/submit-expense — khác số tiền thì vẫn ghi được', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense', submit({ note: 'cà phê', amount: 40000 }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'fill');
});

test('POST /api/submit-expense — force: true cho phép ghi dù trùng 2 phút', async () => {
  fake.load(fixtures.workbookWithRecentDuplicate(
    'cà phê', 35000, app.withTime(app.getTodayVN())
  ));

  const r = await api('POST', '/api/submit-expense',
    submit({ note: 'cà phê', amount: 35000, force: true }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.mode, 'fill');
  assert.match(lastLog()[10], /xác nhận trùng/);
});

// ---------- Chống ghi trùng khi RETRY (idempotency key) ----------

test('POST /api/submit-expense — retry cùng clientRequestId thì KHÔNG ghi thêm dòng', async () => {
  const id = 'req-test-0001';
  const body = submit({ note: 'trà đá', amount: 10000, clientRequestId: id });

  const first = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(first.status, 200);
  assert.ok(!first.json.duplicated);
  assert.match(String(lastLog()[10]), /req:req-test-0001/);
  assert.strictEqual(rowsWithNote('trà đá').length, 1);

  const second = await api('POST', '/api/submit-expense',
    submit({ note: 'trà đá', amount: 10000, clientRequestId: id, isRetry: true }));
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.duplicated, true);
  assert.strictEqual(second.json.insertedRow, first.json.insertedRow);
  assert.strictEqual(rowsWithNote('trà đá').length, 1, 'không được ghi thêm dòng');
});

test('POST /api/submit-expense — cùng id + force: true vẫn ghi thêm (user xác nhận)', async () => {
  const id = 'req-test-0002';
  const body = submit({ note: 'bánh mì', amount: 20000, clientRequestId: id });
  const first = await api('POST', '/api/submit-expense', body);
  assert.strictEqual(first.status, 200);

  const second = await api('POST', '/api/submit-expense',
    submit({ note: 'bánh mì', amount: 20000, clientRequestId: id, isRetry: true, force: true }));
  assert.strictEqual(second.status, 200);
  assert.ok(!second.json.duplicated);
  assert.strictEqual(rowsWithNote('bánh mì').length, 2);
});

test('POST /api/submit-expense — clientRequestId sai định dạng thì bỏ qua, vẫn ghi', async () => {
  const r = await api('POST', '/api/submit-expense',
    submit({ note: 'nước mía', amount: 15000, clientRequestId: 'bad id!', isRetry: true }));
  assert.strictEqual(r.status, 200);
  assert.ok(!r.json.duplicated);
  assert.strictEqual(rowsWithNote('nước mía').length, 1);
});

test('POST /api/submit-expense — dòng đã bị xoá tay thì retry ghi lại (không coi là đã ghi)', async () => {
  const id = 'req-test-0003';
  const first = await api('POST', '/api/submit-expense',
    submit({ note: 'gửi xe 2', amount: 5000, clientRequestId: id }));
  assert.strictEqual(first.status, 200);

  // Giả lập user xoá tay đúng các ô app đã ghi
  for (const c of first.json.writtenCols) {
    fake.setCell(fixtures.TEST_TITLE, first.json.insertedRow - 1, c, '');
  }

  const again = await api('POST', '/api/submit-expense',
    submit({ note: 'gửi xe 2', amount: 5000, clientRequestId: id, isRetry: true }));
  assert.strictEqual(again.status, 200);
  assert.ok(!again.json.duplicated);
  assert.strictEqual(rowsWithNote('gửi xe 2').length, 1);
});

test('POST /api/submit-expense — giới hạn số lần ghi mỗi phút', async () => {
  app.resetSubmitRateLimit();
  const limit = app.SUBMIT_RATE_LIMIT;

  for (let i = 0; i < limit; i++) {
    const r = await api('POST', '/api/submit-expense',
      submit({ note: 'spam ' + i, amount: 1000 + i }));
    assert.strictEqual(r.status, 200, 'lần ' + i + ' phải được phép');
  }

  const blocked = await api('POST', '/api/submit-expense',
    submit({ note: 'spam cuối', amount: 999999 }));
  assert.strictEqual(blocked.status, 429);
  assert.match(blocked.json.error, /quá nhanh/);

  app.resetSubmitRateLimit();
});

// ---------- Hoàn tác ----------

test('POST /api/undo — fill: xoá giá trị ô đã ghi, trả nền trắng', async () => {
  const s = await api('POST', '/api/submit-expense', submit());
  const r = await api('POST', '/api/undo', { token: s.json.undoToken });

  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.clearedRow, 5);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 0), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), '');
  assert.deepStrictEqual(fake.bgAt(fixtures.TEST_TITLE, 4, 0), NO_FILL_COLOR);

  // Công thức của dòng không bị xoá (chỉ xoá ô app đã ghi)
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 1), '=IF(H5=TRUE;G5;"0")');
  assert.strictEqual(lastLog()[3], 'hoàn tác');
});

test('POST /api/undo — insert: xoá giá trị, GIỮ dòng (không xoá dòng)', async () => {
  fake.load(fixtures.workbook({ template: false }));
  const s = await api('POST', '/api/submit-expense', submit({ note: 'cà phê', amount: 25000 }));
  assert.strictEqual(fake.sheet(fixtures.TEST_TITLE).grid.length, 6);

  const r = await api('POST', '/api/undo', { token: s.json.undoToken });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.clearedRow, 5);

  // Dòng vẫn còn (không xoá) → không làm #REF! công thức
  const grid = fake.sheet(fixtures.TEST_TITLE).grid;
  assert.strictEqual(grid.length, 6);
  assert.strictEqual(grid[5][0], 'TỔNG');
  for (let c = 0; c < 8; c++) assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, c), '');

  // Không gửi lệnh xoá dòng nào
  assert.ok(!fake.getState().batchLog.some(q => q.deleteDimension));
  assert.strictEqual(lastLog()[3], 'hoàn tác');
});

test('POST /api/undo — token rác thì 400', async () => {
  const r = await api('POST', '/api/undo', { token: 'khong-hop-le' });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /không hợp lệ|hết hạn/);
});

test('POST /api/undo — dòng bị sửa tay sau khi ghi thì 409', async () => {
  const s = await api('POST', '/api/submit-expense', submit());
  fake.setCell(fixtures.TEST_TITLE, 4, 5, 'đã sửa tay');

  const r = await api('POST', '/api/undo', { token: s.json.undoToken });
  assert.strictEqual(r.status, 409);
  assert.match(r.json.error, /đã thay đổi/);
});

test('POST /api/undo — tab chỉ đọc thì 400 (không xoá gì)', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  app.invalidateUsersCache();
  const token = app.signUndo({
    gid: fixtures.SUMMARY_GID, row: 2, mode: 'fill', cols: [0],
    fp: 'x', exp: Date.now() + 60 * 1000
  });
  const r = await api('POST', '/api/undo', { token });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
});

// ---------- Lịch sử ----------

test('GET /api/history/:tableKey — trả các dòng gần nhất, 404 nếu sai bảng', async () => {
  const ok = await api('GET',
    `/api/history/${encodeURIComponent(fixtures.TABLE_NAME)}?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.table.key, fixtures.TABLE_NAME);
  assert.strictEqual(ok.json.rows.length, 1);
  assert.strictEqual(ok.json.rows[0][5], 'Xăng');

  const miss = await api('GET', `/api/history/khong-co?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(miss.status, 404);
});

// ---------- Tích "Ai Chi" ngay trên app + dòng TỔNG ----------

test('GET /dashboard — có checkbox "Ai Chi" và dòng TỔNG dưới lịch sử', async () => {
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /class="payer-check"/);
  assert.match(r.text, /data-row="4"/);
  assert.match(r.text, /TỔNG/);
  assert.match(r.text, /Tích = Anh trả/);
  // Cột "Ai Chi" được đưa lên ngay sau NGÀY để bấm được trên điện thoại
  assert.match(r.text, /<th>NGÀY<\/th>\s*<th>Ai Chi<\/th>/);
  // Menu ☰ cho điện thoại
  assert.match(r.text, /id="menuBtn"/);
  assert.match(r.text, /id="navMenu"/);
  assert.match(r.text, /\/js\/nav\.js\?v=1/);
});

test('GET /dashboard — lịch sử cùng thứ tự dòng với Sheet (cũ trên, mới dưới)', async () => {
  const rows = [
    ['TIỀN CHI'],
    [],
    fixtures.HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['05/12/2026 09:00', '', 30000, '', 'Em', 'Cà phê', 30000, false],
    ['TỔNG', '=SUM(B4:B5)', '=SUM(C4:C5)', '', '', '', '', '']
  ];
  fake.load(fixtures.workbook({ rows }));
  app.invalidateUsersCache();
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  const pos4 = r.text.indexOf('data-row="4"');
  const pos5 = r.text.indexOf('data-row="5"');
  assert.ok(pos4 > 0 && pos5 > 0);
  assert.ok(pos4 < pos5, 'dòng 4 (cũ) phải đứng trước dòng 5 (mới)');
});

test('GET /api/history/:tableKey — trả dòng theo thứ tự Sheet', async () => {
  const rows = [
    ['TIỀN CHI'],
    [],
    fixtures.HEADER.slice(),
    ['04/12/2026 15:34', '', 20000, '', 'Em', 'Xăng', 20000, false],
    ['05/12/2026 09:00', '', 30000, '', 'Em', 'Cà phê', 30000, false],
    ['TỔNG', '=SUM(B4:B5)', '=SUM(C4:C5)', '', '', '', '', '']
  ];
  fake.load(fixtures.workbook({ rows }));
  app.invalidateUsersCache();
  const r = await api('GET',
    `/api/history/${encodeURIComponent(fixtures.TABLE_NAME)}?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.rows.length, 2);
  assert.strictEqual(r.json.rows[0][5], 'Xăng');
  assert.strictEqual(r.json.rows[1][5], 'Cà phê');
});

test('GET /dashboard — có select chọn bảng tuần cho lịch sử', async () => {
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /id="historyTableSelect"/);
  assert.match(r.text, /<optgroup label="Bảng tuần">/);
  // Option của bảng đang xem: nhãn "Tuần NN · N dòng" và được chọn sẵn
  assert.match(r.text, /<option value="TỔNG CHI TUẦN 04_2"[^>]*selected>Tuần 04 · \d+ dòng<\/option>/);
});

test('GET /dashboard — không hiện dòng trắng chỉ có công thức/checkbox', async () => {
  const rows = [
    ['TIỀN CHI'],
    [],
    fixtures.HEADER.slice(),
    ['', '', '', '', '', '', '', false],
    ['TỔNG', '=SUM(B4:B4)', '=SUM(C4:C4)', '', '', '', '', '']
  ];
  fake.load(fixtures.workbook({ rows }));

  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /Chưa có dữ liệu/);
  assert.doesNotMatch(r.text, /data-row="4"/);
});

test('GET /dashboard?tableKey=lạ — vẫn 200, chọn bảng chi phí đầu tiên', async () => {
  const r = await page('/dashboard?tableKey=khong-co');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /<option value="TỔNG CHI TUẦN 04_2"[^>]*selected>/);
});

test('POST /api/set-payer — tích Anh trả ghi đúng ô H, trả tổng mới', async () => {
  const r = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID,
    tableKey: fixtures.TABLE_NAME,
    row: 4,
    payer: true
  });

  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.payer, true);
  assert.strictEqual(r.json.totals.total, 20000);
  assert.strictEqual(r.json.totals.sums[1], 20000);   // Anh trả
  assert.strictEqual(r.json.totals.sums[2], 0);       // Em trả

  // Chỉ ghi đúng 1 ô H4 của bảng dữ liệu (ngoài dòng nhật ký)
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 7), true);
  const writes = fake.getState().valueWrites
    .filter(w => String(w.range).includes(fixtures.TEST_TITLE));
  assert.strictEqual(writes.length, 1);
  assert.match(String(writes[0].range), /H4$/);

  // Nhật ký ghi lại ai đổi
  const log = lastLog();
  assert.strictEqual(log[1], fixtures.OWNER);
  assert.strictEqual(log[3], 'đổi ai chi');
  assert.strictEqual(log[6], '4');
  assert.strictEqual(log[10], 'Anh trả');
});

test('POST /api/set-payer — bỏ tích thì ghi FALSE (Em trả)', async () => {
  await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4, payer: true
  });
  const r = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4, payer: false
  });

  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.payer, false);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 3, 7), false);
  assert.strictEqual(r.json.totals.sums[1], 0);
  assert.strictEqual(r.json.totals.sums[2], 20000);
  assert.strictEqual(lastLog()[10], 'Em trả');
});

test('POST /api/set-payer — dòng ngoài vùng dữ liệu / dòng tổng bị chặn', async () => {
  const header = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 3, payer: true
  });
  assert.strictEqual(header.status, 400);
  assert.match(header.json.error, /ngoài vùng dữ liệu/);

  const total = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 6, payer: true
  });
  assert.strictEqual(total.status, 400);

  // Không ghi gì vào Sheet
  assert.strictEqual(fake.getState().valueWrites.length, 0);
});

test('POST /api/set-payer — bảng lạ 404, tab chỉ đọc 400, chưa đăng nhập 401', async () => {
  const miss = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: 'khong-co', row: 4, payer: true
  });
  assert.strictEqual(miss.status, 404);

  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const readOnly = await api('POST', '/api/set-payer', {
    sheetId: fixtures.SUMMARY_GID, tableKey: fixtures.TABLE_NAME, row: 4, payer: true
  });
  assert.strictEqual(readOnly.status, 400);
  assert.match(readOnly.json.error, /chỉ đọc/);

  const anon = await api('POST', '/api/set-payer', {
    sheetId: fixtures.TEST_GID, tableKey: fixtures.TABLE_NAME, row: 4, payer: true
  }, { cookie: false });
  assert.strictEqual(anon.status, 401);
});

// ---------- Nhóm (du lịch) ----------

test('POST /api/submit-expense — ghi Nhóm vào đúng cột Nhóm', async () => {
  loadTravelWorkbook();
  const r = await api('POST', '/api/submit-expense', {
    sheetId: fixtures.TEST_GID,
    tableKey: '0',
    date: '11/12/2026',
    note: 'Bánh căn',
    amount: 50000,
    category: 'Ăn uống'
  });
  assert.strictEqual(r.status, 200);
  const row = r.json.insertedRow;
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 1), 'Bánh căn');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 2), 50000);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, row - 1, 4), 'Ăn uống');
});

test('POST /api/set-category — đổi nhóm dòng có sẵn', async () => {
  loadTravelWorkbook();
  const r = await api('POST', '/api/set-category', {
    sheetId: fixtures.TEST_GID,
    tableKey: '0',
    row: 2,
    category: 'Ăn uống'
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 1, 4), 'Ăn uống');
});

test('GET /dashboard — bảng du lịch có ô chọn Nhóm', async () => {
  loadTravelWorkbook();
  const r = await page('/dashboard');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /id="pGroup"/);
  assert.match(r.text, /CATEGORY_COL = 4/);
  assert.match(r.text, /<option value="Di chuyển">/);
  assert.match(r.text, /class="category-select"/);
});

// ---------- Quyền ----------

test('tài khoản bị "tạm dừng" mất quyền ngay dù cookie còn hạn', async () => {
  fake.load(fixtures.workbook({ memberStatus: 'tạm dừng' }));
  app.invalidateUsersCache();

  const r = await api('GET', '/api/sheets', null, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 401);
});

// ---------- Chỉ đọc: không tạo tab ----------

test('thiếu tab Người Dùng — đọc không tự tạo tab', async () => {
  fake.load(fixtures.workbook({ noUsersSheet: true }));
  app.invalidateUsersCache();

  const r = await api('GET', '/api/sheets');
  assert.strictEqual(r.status, 200);
  assert.ok(!fake.getState().sheets.some(s => s.title === fixtures.USERS_TITLE));
  assert.ok(!fake.getState().batchLog.some(q => q.addSheet));
});

test('thiếu tab Người Dùng — người lạ bị từ chối (fail-closed)', async () => {
  fake.load(fixtures.workbook({ noUsersSheet: true }));
  app.invalidateUsersCache();

  const r = await api('GET', '/api/sheets', null, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 401);
  assert.ok(!fake.getState().sheets.some(s => s.title === fixtures.USERS_TITLE));
});

test('mở dashboard khi thiếu tab NHẬT KÝ — không tạo tab, vẫn 200', async () => {
  fake.load(fixtures.workbook({ noLogSheet: true }));
  app.invalidateUsersCache();

  const r = await api('GET', '/dashboard');
  assert.strictEqual(r.status, 200);
  assert.ok(!fake.getState().sheets.some(s => s.title === fixtures.LOG_TITLE));
  assert.ok(!fake.getState().batchLog.some(q => q.addSheet));
});

// ---------- Thống kê tháng (chỉ đọc) ----------

test('GET /api/stats — tổng đúng và không ghi gì vào Sheet', async () => {
  const r = await api('GET',
    `/api/stats?sheetId=${fixtures.TEST_GID}&tableKey=${encodeURIComponent(fixtures.TABLE_NAME)}&month=2026-12`);

  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.TABLE_NAME);
  assert.strictEqual(r.json.month, '2026-12');
  assert.strictEqual(r.json.total, 20000);
  assert.strictEqual(r.json.count, 1);
  assert.strictEqual(r.json.byDay[3].total, 20000);
  assert.ok(Array.isArray(r.json.insights));
  assert.deepStrictEqual(r.json.goals, []);
  assert.strictEqual(r.json.aiEnabled, false);
  // Dữ liệu cho biểu đồ: biết tháng đang chạy để chỉ vẽ tới hôm nay
  assert.strictEqual(r.json.isCurrentMonth, currentMonthVN() === '2026-12');
  assert.ok(Number.isInteger(r.json.todayDay) && r.json.todayDay >= 1 && r.json.todayDay <= 31);

  // Trang thống kê là READ-ONLY: không ghi value, không batchUpdate
  assert.strictEqual(fake.getState().valueWrites.length, 0);
  assert.strictEqual(fake.getState().batchLog.length, 0);
});

test('GET /api/stats — trả Thu – Chi – Lời/Lỗ theo tháng (chỉ đọc)', async () => {
  const wb = fixtures.workbookWithIncome();
  wb[0].title = 'THÁNG 12-2026';
  fake.load(wb);
  app.invalidateUsersCache();

  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.profit.hasIncome, true);
  assert.strictEqual(r.json.profit.income, 1404321);
  assert.strictEqual(r.json.profit.expense, 20000);
  assert.strictEqual(r.json.profit.profit, 1384321);
  assert.strictEqual(r.json.profit.status, 'profit');
  assert.strictEqual(fake.getState().valueWrites.length, 0);
  assert.strictEqual(fake.getState().batchLog.length, 0);

  // Xem tháng khác với tháng của tab → không tính lời/lỗ (tránh lấy thu cả tab)
  const other = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-11`);
  assert.strictEqual(other.status, 200);
  assert.strictEqual(other.json.profit, null);
});

test('GET /api/stats — tab không có bảng thu nhập vẫn trả profit (hasIncome=false)', async () => {
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.profit.hasIncome, false);
  assert.strictEqual(r.json.profit.expense, 20000);
  assert.strictEqual(r.json.profit.status, 'unknown');
});

test('GET /api/stats — kèm tổng tháng trước để so sánh', async () => {
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(r.status, 200);
  assert.ok(r.json.previous);
  assert.strictEqual(r.json.previous.month, '2026-11');
  assert.strictEqual(r.json.previous.monthLabel, 'Tháng 11/2026');
  assert.strictEqual(r.json.previous.total, 0);
  assert.strictEqual(r.json.previous.count, 0);
});

test('GET /api/stats — tableKey lạ thì dùng bảng chi phí đầu tiên', async () => {
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&tableKey=khong-co&month=2026-12`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, fixtures.TABLE_NAME);
});

test('GET /api/stats — thiếu month thì dùng tháng hiện tại (giờ VN)', async () => {
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.month, app.currentMonthVN());
});

test('GET /api/stats — tab hệ thống bị chặn', async () => {
  const r = await api('GET', `/api/stats?sheetId=${fixtures.USERS_GID}&month=2026-12`);
  assert.strictEqual(r.status, 400);
});

test('GET /api/stats — sheetId lạ thì 400', async () => {
  const r = await api('GET', '/api/stats?sheetId=999999');
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
});

test('GET /api/stats — tab TỔNG KẾT bị chặn (chỉ đọc)', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const r = await api('GET', `/api/stats?sheetId=${fixtures.SUMMARY_GID}`);
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
});

test('GET /api/stats — chưa đăng nhập thì 401', async () => {
  const r = await api('GET', '/api/stats', null, { cookie: false });
  assert.strictEqual(r.status, 401);
});

test('GET /api/advice — trả gợi ý rule, AI tắt mặc định', async () => {
  const r = await api('GET',
    `/api/advice?sheetId=${fixtures.TEST_GID}&tableKey=${encodeURIComponent(fixtures.TABLE_NAME)}&month=2026-12`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.month, '2026-12');
  assert.ok(Array.isArray(r.json.insights));
  assert.ok(r.json.insights.length > 0);
  assert.strictEqual(r.json.ai.enabled, false);
  assert.strictEqual(r.json.ai.text, null);
});

test('GET /api/advice — chưa đăng nhập thì 401', async () => {
  const r = await api('GET', '/api/advice', null, { cookie: false });
  assert.strictEqual(r.status, 401);
});

test('GET /api/advice — tab chỉ đọc bị chặn', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  const r = await api('GET', `/api/advice?sheetId=${fixtures.SUMMARY_GID}`);
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
});

test('GET /api/advice — sheetId lạ thì 400', async () => {
  const r = await api('GET', '/api/advice?sheetId=999999');
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
});

test('POST /api/goals — lưu mục tiêu, stats trả tiến độ, không ghi tab dữ liệu', async () => {
  const r = await api('POST', '/api/goals', goal());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.ok(r.json.id);
  assert.ok(fake.sheet('MỤC TIÊU'));

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(s.status, 200);
  assert.strictEqual(s.json.goals.length, 1);
  const g = s.json.goals[0];
  assert.strictEqual(g.type, 'chi_tieu');
  assert.strictEqual(g.target, 50000);
  assert.strictEqual(g.actual, 20000);
  assert.strictEqual(g.remaining, 30000);
  assert.strictEqual(g.status, 'good');

  assert.ok(!fake.getState().valueWrites.some(w => String(w.range).includes(fixtures.TEST_TITLE)));
});

test('POST /api/goals — chấp nhận kỳ vượt tháng, hiện ở cả 2 tháng', async () => {
  const r = await api('POST', '/api/goals', goal({
    type: 'tiet_kiem',
    amount: 5000000,
    from: '1/12/2026',
    to: '31/1/2027',
    note: 'Testtt'
  }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);

  // Mục tiêu hiện ở mọi tháng giao với kỳ (12/2026 và 1/2027)
  const dec = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  const jan = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2027-01`);
  assert.strictEqual(dec.json.goals.length, 1);
  assert.strictEqual(jan.json.goals.length, 1);

  const g = dec.json.goals[0];
  assert.strictEqual(g.crossMonth, true);
  assert.strictEqual(g.fromText, '1/12/2026');
  assert.strictEqual(g.toText, '31/1/2027');
  assert.strictEqual(g.target, 5000000);
});

test('GET /stats — có popup thêm/sửa mục tiêu, popup xoá, popup chúc mừng, nạp stats.js v37', async () => {
  const r = await page('/stats');
  assert.strictEqual(r.status, 200);
  assert.match(r.text, /id="goalModal"/);
  assert.match(r.text, /id="goalConfirm"/);
  assert.match(r.text, /id="goalCelebrate"/);
  assert.match(r.text, /id="goalFormError"/);
  assert.match(r.text, /id="statsToast"/);
  assert.match(r.text, /id="goalCopyBtn"/);
  assert.match(r.text, /id="menuBtn"/);
  assert.match(r.text, /id="profitCard"/);
  assert.match(r.text, /id="profitIncome"/);
  assert.match(r.text, /id="profitNet"/);
  assert.match(r.text, /\/js\/nav\.js\?v=1/);
  assert.match(r.text, /\/js\/stats\.js\?v=37/);
  assert.match(r.text, /id="monthInput"/);
  assert.match(r.text, /shiftMonth\(-1\)/);
  assert.match(r.text, /shiftMonth\(1\)/);
});

test('POST /api/goals — sửa mục tiêu theo id', async () => {
  const first = await api('POST', '/api/goals', goal());
  const id = first.json.id;

  const second = await api('POST', '/api/goals', goal({ id, amount: 10000 }));
  assert.strictEqual(second.status, 200);
  assert.strictEqual(second.json.id, id);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(s.json.goals.length, 1);
  assert.strictEqual(s.json.goals[0].target, 10000);
  assert.strictEqual(s.json.goals[0].status, 'over');
});

test('POST /api/goals — xoá mục tiêu (xoá mềm)', async () => {
  const first = await api('POST', '/api/goals', goal());
  const del = await api('POST', '/api/goals', { action: 'delete', id: first.json.id });
  assert.strictEqual(del.status, 200);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.deepStrictEqual(s.json.goals, []);
});

test('POST /api/goals — copy mục tiêu từ tháng trước, bỏ qua trùng', async () => {
  const nov = await api('POST', '/api/goals', goal({
    month: '2026-11', from: '01/11/2026', to: '30/11/2026'
  }));
  assert.strictEqual(nov.status, 200);

  const copy = await api('POST', '/api/goals', {
    action: 'copy',
    sheetId: fixtures.TEST_GID,
    month: '2026-12',
    fromMonth: '2026-11'
  });
  assert.strictEqual(copy.status, 200);
  assert.strictEqual(copy.json.copied, 1);
  assert.strictEqual(copy.json.skipped, 0);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(s.status, 200);
  assert.strictEqual(s.json.goals.length, 1);
  assert.strictEqual(s.json.goals[0].fromText, '1/12/2026');
  assert.strictEqual(s.json.goals[0].toText, '30/12/2026');

  const again = await api('POST', '/api/goals', {
    action: 'copy',
    sheetId: fixtures.TEST_GID,
    month: '2026-12',
    fromMonth: '2026-11'
  });
  assert.strictEqual(again.status, 200);
  assert.strictEqual(again.json.copied, 0);
  assert.strictEqual(again.json.skipped, 1);
});

test('POST /api/goals — copy tháng không hợp lệ thì 400', async () => {
  const r = await api('POST', '/api/goals', {
    action: 'copy',
    sheetId: fixtures.TEST_GID,
    month: '2026-13'
  });
  assert.strictEqual(r.status, 400);
});

test('POST /api/goals — mục tiêu theo nhóm khớp nội dung', async () => {
  const r = await api('POST', '/api/goals', goal({
    type: 'nhom', category: 'Xăng', amount: 50000
  }));
  assert.strictEqual(r.status, 200);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  const g = s.json.goals.find(x => x.type === 'nhom');
  assert.ok(g);
  assert.strictEqual(g.actual, 20000);
  assert.match(g.title, /Xăng/);
});

test('POST /api/goals — mục tiêu tiết kiệm khi chưa có bảng thu nhập', async () => {
  const r = await api('POST', '/api/goals', goal({ type: 'tiet_kiem', amount: 100000 }));
  assert.strictEqual(r.status, 200);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  const g = s.json.goals[0];
  assert.strictEqual(g.hasIncome, false);
  assert.strictEqual(g.actual, 0);              // không có bảng thu → thu = 0
  assert.strictEqual(g.remaining, 100000);
  assert.strictEqual(g.status, 'info');
});

test('POST /api/goals — "Để dành" lấy tổng CẢ bảng thu nhập, không trừ chi', async () => {
  fake.load(fixtures.workbookWithIncome());
  app.invalidateUsersCache();

  const r = await api('POST', '/api/goals', goal({ type: 'tiet_kiem', amount: 3000000 }));
  assert.strictEqual(r.status, 200);

  const s = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(s.status, 200);
  const g = s.json.goals[0];

  assert.strictEqual(g.hasIncome, true);
  // 654.321 (dòng 21-22/11) + 750.000 (dòng 6/12) — không lọc theo ngày
  assert.strictEqual(g.income, 1404321);
  assert.strictEqual(g.actual, 1404321);
  // Chi vẫn được tính nhưng KHÔNG trừ vào "Để dành"
  assert.strictEqual(g.expense, 20000);
  assert.strictEqual(g.remaining, 1595679);
  assert.strictEqual(g.percent, 47);
  assert.strictEqual(typeof g.daysLeft, 'number');
});

test('POST /api/goals — dữ liệu sai bị từ chối', async () => {
  const bad = [
    goal({ amount: 0 }),
    goal({ month: '2026-13' }),
    goal({ type: 'sai' }),
    goal({ from: '20/12/2026', to: '10/12/2026' }),
    goal({ from: 'không phải ngày' }),
    goal({ type: 'nhom', category: '' })
  ];
  for (const body of bad) {
    const r = await api('POST', '/api/goals', body);
    assert.strictEqual(r.status, 400, JSON.stringify(body));
  }
});

test('POST /api/goals — chưa đăng nhập thì 401', async () => {
  const r = await api('POST', '/api/goals', goal(), { cookie: false });
  assert.strictEqual(r.status, 401);
});

test('POST /api/goals — GOALS_EDIT_OPEN=false: member 403, owner 200', async () => {
  const old = process.env.GOALS_EDIT_OPEN;
  process.env.GOALS_EDIT_OPEN = 'false';
  try {
    const member = await api('POST', '/api/goals', goal(), {
      cookie: sessionCookie(fixtures.MEMBER)
    });
    assert.strictEqual(member.status, 403);

    const owner = await api('POST', '/api/goals', goal(), {
      cookie: sessionCookie(fixtures.OWNER)
    });
    assert.strictEqual(owner.status, 200);
  } finally {
    if (old === undefined) delete process.env.GOALS_EDIT_OPEN;
    else process.env.GOALS_EDIT_OPEN = old;
  }
});

test('POST /api/goals — mặc định chỉ owner/admin được sửa', async () => {
  const old = process.env.GOALS_EDIT_OPEN;
  delete process.env.GOALS_EDIT_OPEN;
  try {
    const member = await api('POST', '/api/goals', goal(), {
      cookie: sessionCookie(fixtures.MEMBER)
    });
    assert.strictEqual(member.status, 403);

    const owner = await api('POST', '/api/goals', goal(), {
      cookie: sessionCookie(fixtures.OWNER)
    });
    assert.strictEqual(owner.status, 200);
  } finally {
    if (old === undefined) delete process.env.GOALS_EDIT_OPEN;
    else process.env.GOALS_EDIT_OPEN = old;
  }
});

test('POST /api/goals — xoá clear A:J và lưu mới tái dùng dòng trống', async () => {
  const first = await api('POST', '/api/goals', goal());
  const second = await api('POST', '/api/goals', goal({ amount: 20000 }));
  assert.strictEqual(first.status, 200);
  assert.strictEqual(second.status, 200);

  const del = await api('POST', '/api/goals', { action: 'delete', id: first.json.id });
  assert.strictEqual(del.status, 200);

  // Dòng của mục tiêu đã xoá phải trống hoàn toàn (kể cả ID).
  assert.strictEqual(fake.cell(GOALS_SHEET, 1, 0), '');

  const third = await api('POST', '/api/goals', goal({ amount: 30000 }));
  assert.strictEqual(third.status, 200);

  // Mục tiêu mới dùng lại đúng dòng trống, không đẩy xuống dưới.
  assert.strictEqual(fake.cell(GOALS_SHEET, 1, 0), third.json.id);
  assert.strictEqual(fake.cell(GOALS_SHEET, 2, 0), second.json.id);
});

test('POST /api/goals — tab cũ tự đổi header H1 sang "Tên mục tiêu"', async () => {
  fake.getState().sheets.push({
    sheetId: 1856893254,
    title: GOALS_SHEET,
    index: 10,
    rowCount: 1000,
    tables: [],
    protectedRanges: [],
    grid: [[
      'ID', 'Loại', 'Kỳ', 'Từ ngày', 'Đến ngày', 'Đích',
      'Nhóm', 'Ghi chú', 'Cập nhật lúc', 'Người cập nhật'
    ]],
    bg: new Map(),
    fmt: new Map()
  });

  const r = await api('POST', '/api/goals', goal());
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(GOALS_SHEET, 0, 7), 'Tên mục tiêu');
});

test('GET /stats — trang thống kê render được', async () => {
  const r = await api('GET', '/stats');
  assert.strictEqual(r.status, 200);
});

// ---------- Tạo sổ mới (owner/admin) ----------

test('POST /api/sheets — member 403, owner tạo mẫu du lịch 2 tab', async () => {
  const member = await api('POST', '/api/sheets', {
    template: 'travel', name: 'TEST TRIP'
  }, { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 403);

  const owner = await api('POST', '/api/sheets', {
    template: 'travel', name: 'TEST TRIP'
  });
  assert.strictEqual(owner.status, 200);
  assert.strictEqual(owner.json.dataTitle, 'DU LỊCH TEST TRIP');
  assert.strictEqual(owner.json.summaryTitle, 'TỔNG KẾT TEST TRIP');

  const titles = fake.getState().sheets.map(s => s.title);
  assert.ok(titles.includes('DU LỊCH TEST TRIP'));
  assert.ok(titles.includes('TỔNG KẾT TEST TRIP'));
});

test('POST /api/sheets — mẫu trống chỉ tạo 1 tab', async () => {
  const r = await api('POST', '/api/sheets', {
    template: 'blank', name: 'SỔ MỚI'
  });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.dataTitle, 'SỔ MỚI');
  assert.strictEqual(r.json.summaryTitle, null);
  const titles = fake.getState().sheets.map(s => s.title);
  assert.ok(titles.includes('SỔ MỚI'));
  assert.ok(!titles.includes('TỔNG KẾT SỔ MỚI'));
});

test('POST /api/sheets — trùng tên 409, tên sai 400', async () => {
  const first = await api('POST', '/api/sheets', {
    template: 'travel', name: 'TRÙNG TÊN'
  });
  assert.strictEqual(first.status, 200);

  const dup = await api('POST', '/api/sheets', {
    template: 'travel', name: 'TRÙNG TÊN'
  });
  assert.strictEqual(dup.status, 409);

  const bad = await api('POST', '/api/sheets', {
    template: 'travel', name: 'A/B'
  });
  assert.strictEqual(bad.status, 400);
});

test('GET /dashboard — owner thấy nút Tạo sổ, member không thấy', async () => {
  const owner = await page('/dashboard');
  assert.strictEqual(owner.status, 200);
  assert.match(owner.text, /id="newSheetBtn"/);
  assert.match(owner.text, /id="newSheetModal"/);
  assert.match(owner.text, /\/js\/sheets\.js\?v=2/);

  const member = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 200);
  assert.doesNotMatch(member.text, /id="newSheetBtn"/);
});

// ---------- Giới hạn dung lượng ----------

test('POST /api/auth/google — giới hạn số lần thử đăng nhập', async () => {
  app.resetAuthRateLimit();
  const limit = app.AUTH_RATE_LIMIT;

  for (let i = 0; i < limit; i++) {
    const r = await api('POST', '/api/auth/google', {});
    assert.strictEqual(r.status, 400, 'lần ' + i + ' thiếu credential');
  }
  const blocked = await api('POST', '/api/auth/google', {});
  assert.strictEqual(blocked.status, 429);
  assert.match(blocked.json.error, /quá nhiều lần/);

  app.resetAuthRateLimit();
});

test('GET /api/stt-status — báo model đang dùng', async () => {
  const r = await api('GET', '/api/stt-status');
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.enabled, true);
  assert.strictEqual(r.json.provider, 'cloudflare');
  assert.strictEqual(r.json.model, '@cf/openai/whisper-large-v3-turbo');
});

test('POST /api/transcribe — audio quá 1MB trả 413 (không phải 500)', async () => {
  const big = Buffer.alloc(1024 * 1024 + 2048, 1);
  const r = await rawPost('/api/transcribe', big);
  assert.strictEqual(r.status, 413);
  assert.match(r.json.error, /quá lớn/);
});

test('Footer phiên bản — hiển thị ở cả /, /dashboard và /stats', async () => {
  const pkgVer = require('../package.json').version;
  const re = new RegExp(`<footer class="app-footer">Phiên bản v${pkgVer.replace(/\./g, '\\.')}`);

  const w = await page('/', { cookie: false });
  assert.strictEqual(w.status, 200);
  assert.match(w.text, re);

  const d = await page('/dashboard');
  assert.strictEqual(d.status, 200);
  assert.match(d.text, re);

  const s = await page('/stats');
  assert.strictEqual(s.status, 200);
  assert.match(s.text, re);
});
