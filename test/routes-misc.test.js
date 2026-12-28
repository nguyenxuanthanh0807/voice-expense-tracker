// =====================================================
// TEST ROUTES — tạo sổ, giới hạn gọi, STT, footer phiên bản
// Dùng route-harness (Sheets giả in-memory, không cần credentials).
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { OAuth2Client } = require('google-auth-library');
const {
  setupRouteTests, api, page, rawPost, submit, goal, sessionCookie,
  loadTravelWorkbook, lastLog, rowsWithNote, fake, fixtures, app,
  HIGHLIGHT_COLOR, NO_FILL_COLOR, GOALS_SHEET, currentMonthVN
} = require('../test-support/route-harness');

setupRouteTests();

// Giả lập Google trả payload cho ID token (không gọi mạng)
function stubGooglePayload(payload, err) {
  const orig = OAuth2Client.prototype.verifyIdToken;
  OAuth2Client.prototype.verifyIdToken = async () => {
    if (err) throw err;
    return { getPayload: () => payload };
  };
  return () => { OAuth2Client.prototype.verifyIdToken = orig; };
}

// ---------- Tạo sổ mới (owner/admin) ----------

test('POST /api/sheets — member 403, owner tạo mẫu du lịch 2 tab từ gốc ĐÀ LẠT', async () => {
  fake.load(fixtures.workbookWithTravelTemplate());
  fake.setValidation('DU LỊCH ĐÀ LẠT', 1, 3, { condition: { type: 'BOOLEAN' } });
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

  // Tab dữ liệu chỉ còn header, không sót dữ liệu Đà Lạt
  assert.strictEqual(fake.cell('DU LỊCH TEST TRIP', 0, 0), 'Ngày');
  assert.strictEqual(fake.cell('DU LỊCH TEST TRIP', 1, 1), '');

  // Tổng kết: đổi tên chuyến, xoá ô nhập + plan cũ, công thức trỏ tab mới
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 2, 1), 'TEST TRIP');
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 3, 1), '');
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 9, 1), '');
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 3, 4), '');
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 5, 7), '');
  assert.strictEqual(
    fake.cell('TỔNG KẾT TEST TRIP', 4, 4),
    "=SUM('DU LỊCH TEST TRIP'!C2:C)"
  );
  assert.strictEqual(fake.cell('TỔNG KẾT TEST TRIP', 10, 1), '=B8+B9+B10');
  assert.match(fake.cell('TỔNG KẾT TEST TRIP', 60, 0), /QUERY\('DU LỊCH TEST TRIP'!A2:F/);
  assert.strictEqual(
    fake.validationAt('DU LỊCH TEST TRIP', 1, 3).condition.type,
    'BOOLEAN'
  );

  // Sổ du lịch mới tự đặt vùng bảo vệ công thức/tiêu đề cho cả 2 tab
  const newIds = fake.getState().sheets
    .filter(s => ['DU LỊCH TEST TRIP', 'TỔNG KẾT TEST TRIP'].includes(s.title))
    .map(s => s.sheetId);
  const prot = fake.getState().batchLog
    .filter(r => r.addProtectedRange)
    .map(r => r.addProtectedRange.protectedRange);
  assert.ok(prot.some(p => p.range.sheetId === newIds[0]), 'tab dữ liệu có vùng bảo vệ');
  assert.ok(prot.some(p => p.range.sheetId === newIds[1]), 'tab tổng kết có vùng bảo vệ');
  assert.ok(prot.filter(p => p.range.sheetId === newIds[1]).length > 5, 'bảo vệ nhiều ô công thức');
});

test('POST /api/sheets — thiếu tab gốc ĐÀ LẠT báo lỗi rõ', async () => {
  const r = await api('POST', '/api/sheets', {
    template: 'travel', name: 'THIẾU GỐC'
  });
  assert.strictEqual(r.status, 500);
  assert.match(r.json.error, /tab mẫu gốc/);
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
  fake.load(fixtures.workbookWithTravelTemplate());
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
  assert.match(owner.text, /\/js\/sheets\.js\?v=\d+/);
  assert.match(owner.text, /id="historySearch"/);
  assert.match(owner.text, /window\.CURRENT_USER/);
  assert.match(owner.text, /id="pNote"/);
  assert.doesNotMatch(owner.text, /id="pCategory"/);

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

// ---------- Đăng nhập / đăng xuất ----------

test('POST /api/auth/google — email lạ bị từ chối 403', async () => {
  app.resetAuthRateLimit();
  const restore = stubGooglePayload({
    email: 'la@test.local', name: 'Lạ', email_verified: true, picture: ''
  });
  try {
    const r = await api('POST', '/api/auth/google', { credential: 'fake-token' }, { cookie: false });
    assert.strictEqual(r.status, 403);
    assert.match(r.json.error, /không có quyền/);
  } finally {
    restore();
  }
});

test('POST /api/auth/google — tài khoản tạm dừng bị từ chối 403', async () => {
  app.resetAuthRateLimit();
  fake.load(fixtures.workbook({ memberStatus: 'tạm dừng' }));
  app.invalidateUsersCache();
  const restore = stubGooglePayload({
    email: fixtures.MEMBER, name: 'Em', email_verified: true, picture: ''
  });
  try {
    const r = await api('POST', '/api/auth/google', { credential: 'fake-token' }, { cookie: false });
    assert.strictEqual(r.status, 403);
    assert.match(r.json.error, /tạm dừng/);
  } finally {
    restore();
  }
});

test('POST /api/auth/google — đăng nhập thành công, đặt cookie và ghi nhật ký', async () => {
  app.resetAuthRateLimit();
  const restore = stubGooglePayload({
    email: fixtures.MEMBER, name: 'Em', email_verified: true, picture: 'https://img.test/a.png'
  });
  try {
    const r = await api('POST', '/api/auth/google', { credential: 'fake-token' }, { cookie: false });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.json.success, true);
    assert.strictEqual(r.json.user.email, fixtures.MEMBER);
    assert.strictEqual(r.json.user.role, 'editor');
    assert.match(String(r.headers.get('set-cookie')), /vet_session=/);
    assert.strictEqual(lastLog()[3], 'đăng nhập');
  } finally {
    restore();
  }
});

test('POST /api/auth/google — token Google lỗi trả 401', async () => {
  app.resetAuthRateLimit();
  const restore = stubGooglePayload(null, new Error('token hỏng'));
  try {
    const r = await api('POST', '/api/auth/google', { credential: 'bad-token' }, { cookie: false });
    assert.strictEqual(r.status, 401);
    assert.match(r.json.error, /Đăng nhập thất bại/);
  } finally {
    restore();
  }
});

test('POST /api/auth/logout — xoá cookie và trả success', async () => {
  const r = await api('POST', '/api/auth/logout', {},
    { cookie: sessionCookie(fixtures.OWNER) });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  const setCookie = String(r.headers.get('set-cookie'));
  assert.match(setCookie, /vet_session=;/);
  assert.match(setCookie, /Max-Age=0/);
});

test('GET /api/auth/me — chưa đăng nhập trả user null', async () => {
  const r = await api('GET', '/api/auth/me', null, { cookie: false });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.authRequired, true);
  assert.strictEqual(r.json.user, null);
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
