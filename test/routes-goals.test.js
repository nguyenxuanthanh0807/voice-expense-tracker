// =====================================================
// TEST ROUTES — mục tiêu (thêm/sửa/xoá/copy/quyền)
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

test('GET /stats — có popup thêm/sửa mục tiêu, popup xoá, popup chúc mừng, nạp stats-core.js', async () => {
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
  // CSS partial phải nằm TRONG thẻ <style> (thiếu thẻ là in CSS ra trang)
  assert.match(r.text, /<style>[\s\S]*\.header\s*\{[\s\S]*<\/style>/);
  assert.match(r.text, /\/js\/nav\.js\?v=1/);
  assert.match(r.text, /\/shared\/format\.js\?v=1/);
  assert.match(r.text, /\/js\/stats-core\.js\?v=\d+/);
  assert.match(r.text, /\/js\/stats-main\.js\?v=\d+/);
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
