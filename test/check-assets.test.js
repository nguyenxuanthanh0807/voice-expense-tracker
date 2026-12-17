// =====================================================
// TEST CHECK-ASSETS — đối chiếu ?v= views với PRECACHE sw.js
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const {
  extractPrecache, extractRefs, analyzeAssets, checkAssets
} = require('../scripts/check-assets.js');

test('extractPrecache — đọc đúng mảng chuỗi trong sw.js', () => {
  const sw = "const CACHE = 'vet-v60';\nconst PRECACHE = [\n  '/',\n  '/js/a.js?v=1',\n  \"/shared/b.js?v=2\"\n];";
  assert.deepStrictEqual(extractPrecache(sw), ['/', '/js/a.js?v=1', '/shared/b.js?v=2']);
  assert.strictEqual(extractPrecache('không có gì'), null);
});

test('extractRefs — chỉ lấy asset nội bộ, bỏ link ngoài và trang', () => {
  const html = [
    '<script src="/js/a.js?v=1"></script>',
    '<script src="https://accounts.google.com/gsi/client"></script>',
    '<link rel="manifest" href="/manifest.webmanifest">',
    '<a href="/dashboard">Dashboard</a>',
    '<img src="/icons/icon-192.png">'
  ].join('\n');
  const refs = extractRefs(html);
  assert.ok(refs.includes('/js/a.js?v=1'));
  assert.ok(refs.includes('/manifest.webmanifest'));
  assert.ok(refs.includes('/icons/icon-192.png'));
  assert.ok(!refs.includes('/dashboard'));
  assert.ok(!refs.some(r => r.includes('accounts.google.com')));
});

test('analyzeAssets — bắt lệch version giữa views và sw.js', () => {
  const res = analyzeAssets({
    swText: "const PRECACHE = ['/js/ui-form.js?v=2'];",
    views: { 'dashboard.ejs': '<script src="/js/ui-form.js?v=3"></script>' },
    fileExists: () => true
  });
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors.some(e => /lệch version/.test(e)));
});

test('analyzeAssets — báo thiếu asset trong PRECACHE và trùng mục', () => {
  const res = analyzeAssets({
    swText: "const PRECACHE = ['/js/a.js?v=1', '/js/a.js?v=1'];",
    views: { 'dashboard.ejs': '<script src="/js/b.js?v=1"></script>' },
    fileExists: () => true
  });
  assert.strictEqual(res.ok, false);
  assert.ok(res.errors.some(e => /PRECACHE bị trùng/.test(e)));
  assert.ok(res.errors.some(e => /thiếu trong PRECACHE/.test(e)));
});

test('checkAssets — repo hiện tại khớp views với sw.js', () => {
  const res = checkAssets();
  assert.deepStrictEqual(res.errors, []);
  assert.strictEqual(res.ok, true);
});
