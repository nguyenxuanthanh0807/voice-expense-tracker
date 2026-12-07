// =====================================================
// TEST CONFIG — fail-fast khi thiếu cấu hình bắt buộc
//
// Chạy trong process con: config đọc env lúc require nên không thể
// thay đổi env của process test hiện tại.
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { spawnSync } = require('node:child_process');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');

function loadConfig(env) {
  return spawnSync(process.execPath, [
    '-e',
    "const c = require('./src/config'); console.log('gid=' + c.SHEET_GID);"
  ], {
    cwd: ROOT,
    env: Object.assign({}, process.env, { NODE_ENV: 'test', VERCEL: '' }, env),
    encoding: 'utf8'
  });
}

test('config — thiếu SHEET_GID thì từ chối khởi động (không default về tab production)', () => {
  const r = loadConfig({ SHEET_GID: '' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /SHEET_GID/);
});

test('config — production thiếu SHEET_GID cũng fail-fast', () => {
  const r = loadConfig({ SHEET_GID: '', NODE_ENV: 'production' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /SHEET_GID/);
});

test('config — SHEET_GID không phải số thì từ chối', () => {
  const r = loadConfig({ SHEET_GID: 'khong-phai-so' });
  assert.notStrictEqual(r.status, 0);
  assert.match(r.stderr, /SHEET_GID/);
});

test('config — SHEET_GID hợp lệ thì nạp được', () => {
  const r = loadConfig({ SHEET_GID: '470002712' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stdout, /gid=470002712/);
});
