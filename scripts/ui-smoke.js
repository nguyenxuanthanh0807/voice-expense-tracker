#!/usr/bin/env node
// =====================================================
// UI SMOKE — kiểm tra nhanh UI thật bằng Chrome + Sheets giả
//
// Chạy: npm run smoke:ui
// Không cần credentials, không gọi mạng, KHÔNG chạm Sheet thật:
//   - src/sheets-client được thay bằng test-support/fake-sheets.js
//   - server chạy local trên cổng ngẫu nhiên
//   - Chrome mở bằng playwright-core (dùng Chrome đã cài trên máy)
// =====================================================
'use strict';

const http = require('http');
const path = require('path');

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
const app = require('../server');
const { chromium } = require('playwright-core');

function check(cond, msg) {
  if (!cond) throw new Error('UI smoke lỗi: ' + msg);
}

async function main() {
  fake.load(fixtures.workbook());
  app.invalidateUsersCache();

  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const session = app.signSession({
    email: fixtures.OWNER, name: 'Smoke', exp: Date.now() + 60 * 60 * 1000
  });

  let browser;
  try {
    browser = await chromium.launch({
      channel: 'chrome',
      headless: process.env.UI_SMOKE_HEADED !== '1'
    });
    const context = await browser.newContext();
    await context.addCookies([{
      name: 'vet_session', value: session, url: base
    }]);
    const page = await context.newPage();
    const pageErrors = [];
    page.on('pageerror', e => pageErrors.push(e.message));

    // 1) Trang chủ
    const home = await page.goto(base + '/', { waitUntil: 'domcontentloaded' });
    check(home && home.status() === 200, 'trang chủ không trả 200');
    check((await page.title()).includes('Voice Expense Tracker'), 'thiếu tiêu đề trang chủ');

    // 2) Dashboard + ghi 1 khoản qua UI (vào Sheets giả)
    const dash = await page.goto(base + '/dashboard', { waitUntil: 'domcontentloaded' });
    check(dash && dash.status() === 200, 'dashboard không trả 200');
    await page.waitForSelector('#manualInput', { timeout: 15000 });
    // Nhập câu nói bằng tay → panel phân tích hiện ra
    await page.fill('#manualInput', 'mì cay 50k');
    await page.press('#manualInput', 'Enter');
    await page.waitForSelector('#pNote', { state: 'visible', timeout: 15000 });
    check(await page.isVisible('#submitBtn'), 'thiếu nút Ghi vào Google Sheet');
    await page.fill('#pNote', 'smoke test ui');
    await page.fill('#pAmount', '12345');
    const [resp] = await Promise.all([
      page.waitForResponse(r =>
        r.url().includes('/api/submit-expense') && r.request().method() === 'POST',
      { timeout: 15000 }),
      page.click('#submitBtn')
    ]);
    check(resp.status() === 200, 'POST /api/submit-expense trả ' + resp.status());
    const body = await resp.json();
    check(body && body.success === true, 'API không trả success');
    const grid = fake.sheet(fixtures.TEST_TITLE).grid;
    check(grid.some(r => String((r || [])[5] || '').includes('smoke test ui')),
      'dòng vừa ghi không có trong Sheets giả');

    // 3) Trang thống kê
    const stats = await page.goto(base + '/stats', { waitUntil: 'domcontentloaded' });
    check(stats && stats.status() === 200, '/stats không trả 200');
    check((await page.title()).includes('Voice Expense Tracker'), 'thiếu tiêu đề /stats');

    check(pageErrors.length === 0, 'có lỗi JS trên trang: ' + pageErrors.join(' | '));
    console.log('✅ UI smoke OK: trang chủ, dashboard, ghi khoản, /stats');
  } finally {
    if (browser) await browser.close().catch(() => {});
    await new Promise(r => server.close(r));
  }
}

if (require.main === module) {
  main().catch(err => {
    console.error('❌', err.message);
    process.exit(1);
  });
}

module.exports = { main };
