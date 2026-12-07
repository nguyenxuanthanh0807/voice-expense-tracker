const test = require('node:test');
const assert = require('node:assert');
const { securityHeaders, isSameOrigin } = require('../src/security');

test('securityHeaders — có các header cơ bản, HSTS chỉ khi https', () => {
  const h = securityHeaders(false);
  assert.strictEqual(h['X-Content-Type-Options'], 'nosniff');
  assert.strictEqual(h['X-Frame-Options'], 'SAMEORIGIN');
  assert.ok(h['Referrer-Policy']);
  assert.ok(h['Permissions-Policy'].includes('microphone=(self)'));
  assert.ok(h['Content-Security-Policy']);
  assert.strictEqual(h['Content-Security-Policy-Report-Only'], undefined);
  assert.strictEqual(h['Strict-Transport-Security'], undefined);

  const h2 = securityHeaders(true);
  assert.match(h2['Strict-Transport-Security'], /max-age=31536000/);
});

test('isSameOrigin — cùng origin thì cho qua', () => {
  assert.ok(isSameOrigin({ origin: 'https://app.vercel.app', host: 'app.vercel.app' }));
  assert.ok(isSameOrigin({ origin: 'https://APP.vercel.app', host: 'app.vercel.app' }));
});

test('isSameOrigin — origin lạ thì chặn (chống CSRF)', () => {
  assert.ok(!isSameOrigin({ origin: 'https://evil.com', host: 'app.vercel.app' }));
  assert.ok(!isSameOrigin({ origin: 'http://app.vercel.app.evil.com', host: 'app.vercel.app' }));
  assert.ok(!isSameOrigin({ origin: 'không-phải-url', host: 'app.vercel.app' }));
});

test('isSameOrigin — không có Origin thì xét Referer', () => {
  assert.ok(isSameOrigin({ referer: 'https://app.vercel.app/dashboard', host: 'app.vercel.app' }));
  assert.ok(!isSameOrigin({ referer: 'https://evil.com/x', host: 'app.vercel.app' }));
  assert.ok(!isSameOrigin({ referer: 'sai-url', host: 'app.vercel.app' }));
});

test('isSameOrigin — không có manh mối (curl) thì cho qua; thiếu host thì chặn', () => {
  assert.ok(isSameOrigin({ host: 'app.vercel.app' }));
  assert.ok(!isSameOrigin({ origin: 'https://app.vercel.app' }));
});
