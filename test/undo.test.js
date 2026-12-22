const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const app = require('../server.js');

const { signUndo, verifyUndo, rowFingerprint } = app;
const NOW = 1_700_000_000_000;

test('signUndo / verifyUndo — token hợp lệ', () => {
  const payload = { gid: 1194278633, row: 28, fp: 'abcdef1234567890', exp: NOW + 60000 };
  const token = signUndo(payload);
  assert.deepStrictEqual(verifyUndo(token, NOW), payload);
});

test('verifyUndo — sai chữ ký thì từ chối', () => {
  const token = signUndo({ gid: 1, row: 2, fp: 'x', exp: NOW + 60000 });
  const [body] = token.split('.');
  assert.strictEqual(verifyUndo(`${body}.AAAA`, NOW), null);
  assert.strictEqual(verifyUndo(`${body}.`, NOW), null);
});

test('verifyUndo — token hết hạn thì từ chối', () => {
  const token = signUndo({ gid: 1, row: 2, fp: 'x', exp: NOW - 1000 });
  assert.strictEqual(verifyUndo(token, NOW), null);
});

test('verifyUndo — token rác thì từ chối', () => {
  assert.strictEqual(verifyUndo('', NOW), null);
  assert.strictEqual(verifyUndo(null, NOW), null);
  assert.strictEqual(verifyUndo(undefined, NOW), null);
  assert.strictEqual(verifyUndo('khong-phai-token', NOW), null);
  assert.strictEqual(verifyUndo('abc.def.ghi', NOW), null);
});

test('verifyUndo — sửa nội dung trong token thì từ chối', () => {
  const token = signUndo({ gid: 1, row: 2, fp: 'x', exp: NOW + 60000 });
  const [body, sig] = token.split('.');
  const fakeBody = Buffer.from(JSON.stringify({ gid: 1, row: 999, fp: 'x', exp: NOW + 60000 }))
    .toString('base64url');
  assert.strictEqual(verifyUndo(`${fakeBody}.${sig}`, NOW), null);
  assert.ok(body.length > 0);
});

test('rowFingerprint — ổn định, nhạy với thay đổi', () => {
  const a = rowFingerprint(['3/12/2026', '', '50.000 đ', '', '', 'mì cay']);
  assert.strictEqual(a, rowFingerprint(['3/12/2026', '', '50.000 đ', '', '', 'mì cay']));
  assert.notStrictEqual(a, rowFingerprint(['3/12/2026', '', '60.000 đ', '', '', 'mì cay']));
  assert.notStrictEqual(a, rowFingerprint(['3/12/2026', '', '50.000 đ', '', '', 'bánh mì']));
  assert.strictEqual(a.length, 16);
});
