// =====================================================
// TEST ROUTES — hoàn tác, lịch sử, tích "Ai Chi"
// Dùng route-harness (Sheets giả in-memory, không cần credentials).
// =====================================================
'use strict';

const { test, afterEach } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, rawPost, submit, goal, sessionCookie,
  loadTravelWorkbook, lastLog, rowsWithNote, fake, fixtures, app,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET, currentMonthVN
} = require('../test-support/route-harness');
const faults = require('../test-support/fake-faults');

setupRouteTests();
afterEach(() => faults.reset());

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

test('POST /api/undo — gắn lại checkbox "Ai Chi" + dropdown "Nhóm" (giữ nhóm tự thêm)', async () => {
  loadTravelWorkbook();
  fake.setValidation(fixtures.TEST_TITLE, 1, 4, {
    condition: {
      type: 'ONE_OF_LIST',
      values: ['Ăn uống', 'Thuê xe'].map(v => ({ userEnteredValue: v }))
    },
    showCustomUi: true
  });
  const s = await api('POST', '/api/submit-expense', {
    sheetId: fixtures.TEST_GID, tableKey: '0', date: '11/12/2026',
    note: 'Bánh can', amount: 50000, category: 'Ăn uống', payer: 'em'
  });
  assert.strictEqual(s.status, 200);
  const row = s.json.insertedRow;
  const r = await api('POST', '/api/undo', { token: s.json.undoToken });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.clearedRow, row);

  const dvs = fake.getState().batchLog
    .filter(q => q.setDataValidation).map(q => q.setDataValidation);
  const payer = dvs.find(d => d.range.startRowIndex === row - 1 && d.range.startColumnIndex === 3);
  const cat = dvs.find(d => d.range.startRowIndex === row - 1 && d.range.startColumnIndex === 4);
  assert.ok(payer && payer.rule.condition.type === 'BOOLEAN', 'phải gắn lại checkbox Ai Chi');
  assert.ok(cat && cat.rule.condition.type === 'ONE_OF_LIST', 'phải gắn lại dropdown Nhóm');
  assert.deepStrictEqual(cat.rule.condition.values.map(v => v.userEnteredValue),
    ['Ăn uống', 'Thuê xe']);
  assert.strictEqual(fake.validationAt(fixtures.TEST_TITLE, row - 1, 3).condition.type, 'BOOLEAN');
  assert.strictEqual(fake.validationAt(fixtures.TEST_TITLE, row - 1, 4).condition.type, 'ONE_OF_LIST');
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

test('POST /api/undo — xoá highlight lỗi vẫn 200, giá trị vẫn được xoá', async () => {
  const s = await api('POST', '/api/submit-expense', submit());
  faults.failNext('batchUpdate', new Error('màu lỗi'),
    { match: a => ((a.requestBody || {}).requests || []).some(q => q.repeatCell) });
  const r = await api('POST', '/api/undo', { token: s.json.undoToken });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 5), '');
  assert.strictEqual(fake.cell(fixtures.TEST_TITLE, 4, 6), '');
});

test('POST /api/undo — lỗi đọc Sheet khi hoàn tác trả 500', async () => {
  const s = await api('POST', '/api/submit-expense', submit());
  faults.failNext('values.get', new Error('sheet down'),
    { match: a => /!A5:[A-Z]+5/.test(String(a.range || '')) });
  const r = await api('POST', '/api/undo', { token: s.json.undoToken });
  assert.strictEqual(r.status, 500);
  assert.match(r.json.error, /Không xoá được dòng/);
});

test('POST /api/undo — tab chỉ đọc thì 400 (không xoá gì)', async () => {
  fake.load(fixtures.workbook({ withSummarySheet: true }));
  app.invalidateUsersCache();
  const token = app.signUndo({
    gid: fixtures.SUMMARY_GID, row: 2, mode: 'fill', cols: [0],
    fp: 'x', exp: 4_102_444_800_000
  });
  const r = await api('POST', '/api/undo', { token });
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /chỉ đọc/);
});

// ---------- Lịch sử ----------

test('GET /api/history/:tableKey — tab đang ẩn thì 400', async () => {
  const wb = fixtures.workbook();
  wb[0].hidden = true;
  fake.load(wb);
  app.invalidateUsersCache();
  const r = await api('GET',
    `/api/history/${encodeURIComponent(fixtures.TABLE_NAME)}?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy tab/);
});

test('GET /api/history/:tableKey — lỗi đọc Sheet trả 500', async () => {
  fake.forceError(new Error('history down'));
  const r = await api('GET',
    `/api/history/${encodeURIComponent(fixtures.TABLE_NAME)}?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 500);
  assert.match(r.json.error, /Không đọc được lịch sử/);
});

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
  // CSS partial phải nằm TRONG thẻ <style> (thiếu thẻ là in CSS ra trang)
  assert.match(r.text, /<style>[\s\S]*\.header\s*\{[\s\S]*<\/style>/);
  assert.match(r.text, /\/js\/nav\.js\?v=1/);
  // Module dùng chung nạp trước script UI
  assert.match(r.text, /\/shared\/week\.js\?v=1/);
  assert.match(r.text, /\/shared\/format\.js\?v=1/);
  assert.match(r.text, /\/js\/recognition\.js\?v=\d+/);
  assert.match(r.text, /\/js\/recognition-server\.js\?v=\d+/);
  const sharedJs = await page('/shared/week.js?v=1');
  assert.strictEqual(sharedJs.status, 200);
  assert.match(sharedJs.text, /WeekLabels/);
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
