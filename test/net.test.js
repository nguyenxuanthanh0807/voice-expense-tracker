// =====================================================
// TEST NET — fetchWithTimeout (thuần, stub global.fetch)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { fetchWithTimeout, isAbortError } = require('../shared/net.js');

test('fetchWithTimeout — trả kết quả khi fetch xong trong hạn', async () => {
  const orig = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200 });
  try {
    const r = await fetchWithTimeout('/x', {}, 100);
    assert.strictEqual(r.ok, true);
  } finally {
    global.fetch = orig;
  }
});

test('fetchWithTimeout — hết giờ ném lỗi TIMEOUT tiếng Việt', async () => {
  const orig = global.fetch;
  global.fetch = (url, opts) => new Promise((resolve, reject) => {
    const sig = opts && opts.signal;
    if (!sig) return; // không có AbortController → không test timeout
    sig.addEventListener('abort', () => {
      const e = new Error('aborted');
      e.name = 'AbortError';
      reject(e);
    });
  });
  try {
    await assert.rejects(
      fetchWithTimeout('/x', {}, 15),
      err => err && err.code === 'TIMEOUT' && /phản hồi quá lâu/i.test(err.message)
    );
  } finally {
    global.fetch = orig;
  }
});

test('isAbortError — nhận AbortError và message abort', () => {
  assert.strictEqual(isAbortError({ name: 'AbortError' }), true);
  assert.strictEqual(isAbortError(new Error('The operation was aborted')), true);
  assert.strictEqual(isAbortError(new Error('network error')), false);
  assert.strictEqual(isAbortError(null), false);
});
