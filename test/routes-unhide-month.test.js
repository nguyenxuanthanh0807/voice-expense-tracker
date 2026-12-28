// =====================================================
// TEST ROUTES — bật (unhide) tab tháng đang ẩn (owner/admin)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  setupRouteTests, api, page, sessionCookie, lastLog, fake, fixtures
} = require('../test-support/route-harness');

setupRouteTests();

function wbWithHiddenFeb() {
  return fixtures.workbook().concat([
    { sheetId: 901, title: 'THÁNG 2-2027', hidden: true, rows: [] }
  ]);
}

test('POST /api/unhide-month — owner bật tab tháng đang ẩn', async () => {
  fake.load(wbWithHiddenFeb());
  const r = await api('POST', '/api/unhide-month', { sheetId: 901 });
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.json.success, true);
  assert.strictEqual(r.json.title, 'THÁNG 2-2027');
  assert.strictEqual(fake.getState().sheets.find(s => s.sheetId === 901).hidden, false);
  assert.strictEqual(lastLog()[3], 'bật tab tháng');
});

test('POST /api/unhide-month — member 403', async () => {
  fake.load(wbWithHiddenFeb());
  const r = await api('POST', '/api/unhide-month', { sheetId: 901 },
    { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(r.status, 403);
});

test('POST /api/unhide-month — từ chối tab không phải tháng / đang hiện / không có', async () => {
  fake.load(wbWithHiddenFeb());
  const bad = await api('POST', '/api/unhide-month', { sheetId: fixtures.TEST_GID });
  assert.strictEqual(bad.status, 400);
  const ok = await api('POST', '/api/unhide-month', { sheetId: 901 });
  assert.strictEqual(ok.status, 200);
  const again = await api('POST', '/api/unhide-month', { sheetId: 901 });
  assert.strictEqual(again.status, 400);
  const missing = await api('POST', '/api/unhide-month', { sheetId: 999 });
  assert.strictEqual(missing.status, 404);
  const noId = await api('POST', '/api/unhide-month', {});
  assert.strictEqual(noId.status, 400);
});

test('GET /dashboard — owner thấy nút Bật tab tháng khi tab hiện tại đang ẩn', async () => {
  const { billingMonthOfDate } = require('../src/month-parse');
  const { getTodayVN } = require('../src/time');
  const bm = billingMonthOfDate(getTodayVN());
  const hiddenTitle = `THÁNG ${bm.month}-${bm.year}`;
  const wb = fixtures.workbook();
  wb[0].title = 'THÁNG 1-2020';
  wb.push({ sheetId: 901, title: hiddenTitle, hidden: true, rows: [] });
  fake.load(wb);
  const owner = await page('/dashboard');
  assert.strictEqual(owner.status, 200);
  assert.match(owner.text, /id="unhideMonthBtn"/);
  assert.match(owner.text, new RegExp('Bật tab ' + hiddenTitle));
  const member = await page('/dashboard', { cookie: sessionCookie(fixtures.MEMBER) });
  assert.strictEqual(member.status, 200);
  assert.doesNotMatch(member.text, /id="unhideMonthBtn"/);
});
