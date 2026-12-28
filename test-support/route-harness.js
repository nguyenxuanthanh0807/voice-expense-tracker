// =====================================================
// ROUTE-HARNESS — dựng app thật với Google Sheets GIẢ cho test route
//
// Không cần credentials, không gọi mạng, không thể chạm Sheet thật:
//   - src/sheets-client được thay bằng bản in-memory (fake-sheets.js)
//   - SPREADSHEET_ID/SHEET_GID là giá trị giả
//   - GOOGLE_APPLICATION_CREDENTIALS trỏ tới file không tồn tại (nếu thay thế thất bại → lỗi, không ghi)
//
// Cách dùng trong test/*.test.js:
//   const h = require('../test-support/route-harness');
//   h.setupRouteTests();
//   test('...', async () => { const r = await h.api('GET', '/api/sheets'); ... });
// =====================================================
'use strict';

const { before, after, beforeEach } = require('node:test');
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

const fake = require('./fake-sheets');
fake.install();

const fixtures = require('./fixtures');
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
  try { json = await res.json(); } catch (e) { /* có thể không phải JSON */ }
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

/** Gắn before/after/beforeEach cho file test (gọi 1 lần ở đầu mỗi file) */
function setupRouteTests() {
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
    if (app.resetEditRateLimit) app.resetEditRateLimit();
    if (app.resetShareRateLimit) app.resetShareRateLimit();
  });
}

module.exports = {
  setupRouteTests, api, page, rawPost, submit, goal, sessionCookie,
  loadTravelWorkbook, lastLog, rowsWithNote, fake, fixtures, app,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET, currentMonthVN
};
