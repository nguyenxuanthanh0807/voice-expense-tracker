// =====================================================
// E2E-LIB — helper dùng chung cho các script test end-to-end
//
// An toàn:
//  - Chỉ chạy trên tab TEST (mặc định gid 470002712), KHÔNG BAO GIỜ chạy trên
//    tab production (gid 1194278633 — cố định, không phụ thuộc SHEET_GID).
//  - Phải có --yes mới chạy (vì script ghi dữ liệu test rồi hoàn tác).
//  - Luôn dọn dữ liệu test còn sót, kể cả khi test lỗi giữa chừng.
//  - Dọn bằng cách XOÁ GIÁ TRỊ (không xoá dòng) để không làm hỏng công thức.
// =====================================================

require('dotenv').config();
const http = require('http');

const app = require('../server');

const TEST_MARKER = 'E2E TEST';
const DEFAULT_TEST_GID = 470002712;      // tab "Bản sao của THÁNG 12"
// gid tab dữ liệu thật — chặn tuyệt đối, dù .env local trỏ staging hay production
const PROD_GID = Number(process.env.PROD_SHEET_GID || 1194278633);
const LOG_GID = 1126465873;

const results = [];

function check(name, ok, detail) {
  results.push({ name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  → ' + detail : ''}`);
}

function summary(title) {
  const failed = results.filter(r => !r.ok);
  console.log(`\n=== ${title}: ${results.length - failed.length}/${results.length} PASS ===`);
  failed.forEach(f => console.log('  FAIL:', f.name, f.detail || ''));
  return failed.length;
}

/** Bắt buộc --yes; in hướng dẫn nếu thiếu */
function requireYes() {
  if (process.argv.includes('--yes')) return;
  console.log('Script này GHI dữ liệu test vào tab test rồi hoàn tác.');
  console.log('Thêm --yes để chạy, ví dụ:  npm run e2e:write -- --yes');
  process.exit(0);
}

/** gid tab test — chặn tuyệt đối tab production */
function targetGid() {
  const arg = process.argv.find(a => a.startsWith('--gid='));
  const gid = Number(arg ? arg.split('=')[1] : (process.env.E2E_GID || DEFAULT_TEST_GID));
  if (!gid) throw new Error('Không xác định được gid tab test.');
  if (gid === PROD_GID) {
    throw new Error(`gid ${gid} là tab PRODUCTION — E2E không được ghi vào đây. Dùng tab test.`);
  }
  return gid;
}

/** Chạy server local trên cổng ngẫu nhiên */
async function startServer() {
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, close: () => new Promise(r => server.close(r)) };
}

function sessionCookie() {
  return 'vet_session=' + app.signSession({
    email: (app.OWNER_EMAILS && app.OWNER_EMAILS[0]) || 'e2e@example.com',
    name: 'E2E Bot',
    exp: Date.now() + 10 * 60 * 1000
  });
}

async function api(base, cookie, method, path, body) {
  const res = await fetch(base + path, {
    method,
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: body ? JSON.stringify(body) : undefined
  });
  let json = null;
  try { json = await res.json(); } catch (e) { /* có thể là HTML */ }
  return { status: res.status, json };
}

/** Tên tab nhật ký (không hardcode chữ có dấu) */
async function logTitle(sheets) {
  const meta = await app.getSpreadsheetMeta(sheets);
  const sh = meta.find(m => m.sheetId === LOG_GID);
  return sh ? sh.title : null;
}

/** Số dòng nhật ký hiện tại (để dọn phần phát sinh khi test) */
async function logRowCount() {
  const sheets = app.getSheetsClient();
  const title = await logTitle(sheets);
  if (!title) return 0;
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `'${title}'!A2:K`
  });
  return (res.data.values || []).length;
}

/**
 * Dọn dòng test còn sót bằng cách XOÁ GIÁ TRỊ ở các cột app ghi.
 * KHÔNG xoá dòng: xoá dòng có thể làm công thức của bảng bị #REF!
 * hoặc tạo dòng tổng trùng.
 */
async function clearTestRows(gid, title, marker) {
  const sheets = app.getSheetsClient();
  const SID = process.env.SPREADSHEET_ID;

  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const rows = await app.readAllValues(sheets, title, { fresh: true });
  const tables = app.detectTables(rows, (meta.find(m => m.sheetId === gid) || {}).tables || []);

  const ranges = [];
  rows.forEach((r, i) => {
    const row1 = i + 1;
    const hasMarker = (r || []).some(c => String(c == null ? '' : c).includes(marker));
    if (!hasMarker) return;

    (r || []).forEach((c, j) => {
      if (String(c == null ? '' : c).includes(marker)) {
        ranges.push(`'${title}'!${app.colLetter(j + 1)}${row1}`);
      }
    });

    const t = tables.find(tb => row1 > tb.headerRow + 1 && row1 <= tb.lastDataRow + 2);
    if (t) {
      const cols = new Set([t.dateCol, t.noteCol]);
      if (t.amountCol >= 0) cols.add(t.amountCol);
      else {
        if (t.hasAnhCol) cols.add(t.anhCol);
        if (t.hasEmCol) cols.add(t.emCol);
      }
      cols.forEach(cc => { if (cc >= 0) ranges.push(`'${title}'!${app.colLetter(cc + 1)}${row1}`); });
    }
  });

  const unique = [...new Set(ranges)];
  if (unique.length === 0) return 0;
  await sheets.spreadsheets.values.batchClear({ spreadsheetId: SID, requestBody: { ranges: unique } });
  return unique.length;
}

/** Dọn các dòng nhật ký do test sinh ra (so khớp theo tên tab test) */
async function cleanupLog(beforeCount, marker, sheetTitle) {
  const sheets = app.getSheetsClient();
  const title = await logTitle(sheets);
  if (!title) return 0;

  const rows = (await sheets.spreadsheets.values.get({
    spreadsheetId: process.env.SPREADSHEET_ID,
    range: `'${title}'!A2:K`
  })).data.values || [];

  const toDelete = [];
  rows.forEach((r, i) => {
    const idx = i + 2;                       // số dòng 1-based
    if (idx <= beforeCount + 1) return;      // dòng cũ, không đụng
    const action = String(r[3] || '');
    const sheet = String(r[4] || '');
    const content = String(r[8] || '');
    const isTestSheet = sheetTitle ? sheet === sheetTitle : false;
    if (content.includes(marker) || (action === 'hoàn tác' && isTestSheet)) {
      toDelete.push(idx);
    }
  });
  if (toDelete.length === 0) return 0;

  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: process.env.SPREADSHEET_ID,
    requestBody: {
      requests: toDelete.sort((a, b) => b - a).map(r => ({
        deleteDimension: { range: { sheetId: LOG_GID, dimension: 'ROWS', startIndex: r - 1, endIndex: r } }
      }))
    }
  });
  return toDelete.length;
}

module.exports = {
  TEST_MARKER, DEFAULT_TEST_GID,
  results, check, summary, requireYes, targetGid,
  startServer, sessionCookie, api,
  clearTestRows, logRowCount, cleanupLog
};
