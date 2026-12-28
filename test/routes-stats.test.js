// =====================================================
// TEST ROUTES — nhóm du lịch, quyền, thống kê, gợi ý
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

test('GET /api/stats — thiếu month thì dùng tháng của tab, không có thì tháng hiện tại (giờ VN)', async () => {
  const { monthKeyOfTitle } = require('../src/month-parse');
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}`);
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.month, monthKeyOfTitle(fixtures.TEST_TITLE) || app.currentMonthVN());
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

test('GET /api/stats — tab không có bảng nào thì 400', async () => {
  fake.load(fixtures.workbook({ rows: [['Không có bảng chi tiêu']] }));
  app.invalidateUsersCache();
  const r = await api('GET', `/api/stats?sheetId=${fixtures.TEST_GID}&month=2026-12`);
  assert.strictEqual(r.status, 400);
  assert.match(r.json.error, /Không tìm thấy bảng nào/);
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
