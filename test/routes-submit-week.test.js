// =====================================================
// TEST ROUTES — chọn bảng tuần khi ghi (thủ công / tự động)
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

test('POST /api/submit-expense — 28/12 ghi vào tab tháng 1 tuần 1; tab tháng 12 báo lệch', async () => {
  const H = fixtures.HEADER.slice();
  const rows = [
    ['TỔNG CHI TUẦN 01'],
    H.slice(),
    ['', '', '', '', '', '', '', false],
    ['TỔNG', '=SUM(B3:B3)', '=SUM(C3:C3)', '', '', '', '', ''],
    [],
    ['TỔNG CHI TUẦN 05'],
    H.slice(),
    ['', '', '', '', '', '', '', false],
    ['TỔNG', '=SUM(B8:B8)', '=SUM(C8:C8)', '', '', '', '', '']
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
  wb[0].title = 'THÁNG 1-2027';
  wb[0].rows = rows;
  wb[0].tables = [meta('TỔNG CHI TUẦN 01', 1, 4), meta('TỔNG CHI TUẦN 05', 6, 9)];
  wb[0].protectedRanges = [];
  fake.load(wb);
  app.invalidateUsersCache();

  // 28/12/2026 thuộc tháng 1/2027 tuần 1 → không bị chặn lệch tháng, tự chọn Tuần 01
  const r = await api('POST', '/api/submit-expense', submit({
    sheetId: fixtures.TEST_GID,
    tableKey: 'TỔNG CHI TUẦN 05',
    date: '28/12/2026 09:00', note: 'Cuối năm 50k', amount: 50000
  }));
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.tableKey, 'TỔNG CHI TUẦN 01');
  assert.deepStrictEqual(r.json.weekAdjusted, { from: 5, to: 1 });

  // Cùng ngày 28/12 trên tab tháng 12 → 409 lệch tháng (khuyên sang tháng 1)
  const wbDec = weekWorkbook();
  fake.load(wbDec);
  const dec = await api('POST', '/api/submit-expense', submit({
    sheetId: fixtures.TEST_GID,
    tableKey: 'TỔNG CHI TUẦN 04',
    date: '28/12/2026 09:00', note: 'Cuối năm 60k', amount: 60000
  }));
  assert.strictEqual(dec.status, 409);
  assert.strictEqual(dec.json.monthMismatch, true);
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
