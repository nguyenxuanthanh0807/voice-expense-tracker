const test = require('node:test');
const assert = require('node:assert');

// Đặt secret cố định trước khi nạp server (module đọc env lúc require)
require('../test-support/env');
process.env.SESSION_SECRET = process.env.SESSION_SECRET || 'test-secret-1234567890';

const app = require('../server.js');
const {
  signSession, verifySession, parseCookies, findUser, isActiveStatus, normalizeEmail
} = app;

const OWNER = 'nguyenthuythanh9999@gmail.com';
const NOW = 1_700_000_000_000;

test('session — ký và đọc lại được', () => {
  const payload = { email: 'a@gmail.com', name: 'A', exp: NOW + 60000 };
  const token = signSession(payload);
  assert.ok(token.includes('.'));
  const out = verifySession(token, NOW);
  assert.strictEqual(out.email, 'a@gmail.com');
  assert.strictEqual(out.name, 'A');
});

test('session — token bị sửa thì từ chối', () => {
  const token = signSession({ email: 'a@gmail.com', exp: NOW + 60000 });
  const [body, sig] = token.split('.');
  // đổi nội dung, giữ chữ ký cũ
  const forged = Buffer.from(JSON.stringify({ email: 'hacker@gmail.com', exp: NOW + 60000 }))
    .toString('base64url') + '.' + sig;
  assert.strictEqual(verifySession(forged, NOW), null);
  // đổi chữ ký
  assert.strictEqual(verifySession(body + '.abc', NOW), null);
  assert.strictEqual(verifySession('', NOW), null);
  assert.strictEqual(verifySession('khong-co-dau-cham', NOW), null);
});

test('session — hết hạn thì từ chối', () => {
  const token = signSession({ email: 'a@gmail.com', exp: NOW - 1000 });
  assert.strictEqual(verifySession(token, NOW), null);
});

test('parseCookies — tách nhiều cookie', () => {
  const c = parseCookies('a=1; vet_session=abc.def; b=x%20y');
  assert.strictEqual(c.a, '1');
  assert.strictEqual(c.vet_session, 'abc.def');
  assert.strictEqual(c.b, 'x y');
  assert.deepStrictEqual(parseCookies(''), {});
});

test('parseCookies — cookie hỏng không làm chết request', () => {
  // "%" là chuỗi escape không hợp lệ → decodeURIComponent ném lỗi
  const c = parseCookies('vet_session=%; ok=1');
  assert.strictEqual(c.ok, '1');
  assert.strictEqual(typeof c.vet_session, 'string');
});

test('normalizeEmail — bỏ khoảng trắng, lower case', () => {
  assert.strictEqual(normalizeEmail('  A@Gmail.COM '), 'a@gmail.com');
  assert.strictEqual(normalizeEmail(null), '');
});

test('isActiveStatus — nhận diện tạm dừng', () => {
  assert.ok(isActiveStatus('hoạt động'));
  assert.ok(isActiveStatus(''));
  assert.ok(!isActiveStatus('tạm dừng'));
  assert.ok(!isActiveStatus('Tạm Dừng'));
  assert.ok(!isActiveStatus('disabled'));
});

test('findUser — owner luôn có quyền, kể cả không có trong tab', () => {
  const u = findUser([], OWNER);
  assert.ok(u);
  assert.strictEqual(u.role, 'owner');
  assert.ok(u.active);

  // owner vẫn là owner dù tab ghi editor
  const u2 = findUser([{ email: OWNER, name: 'X', role: 'editor', status: 'tạm dừng' }], OWNER);
  assert.strictEqual(u2.role, 'owner');
  assert.ok(u2.active);
});

test('findUser — email lạ bị từ chối', () => {
  const users = [{ email: 'em@gmail.com', name: 'Em', role: 'editor', status: 'hoạt động' }];
  assert.strictEqual(findUser(users, 'la@gmail.com'), null);
  assert.strictEqual(findUser(users, ''), null);
});

test('findUser — tài khoản tạm dừng thì active=false', () => {
  const users = [{ email: 'em@gmail.com', name: 'Em', role: 'editor', status: 'tạm dừng' }];
  const u = findUser(users, 'em@gmail.com');
  assert.strictEqual(u.active, false);
});

test('findUser — so khớp không phân biệt hoa thường', () => {
  const users = [{ email: 'em@gmail.com', name: 'Em', role: 'editor', status: 'hoạt động' }];
  assert.ok(findUser(users, 'EM@GMAIL.COM'));
});
