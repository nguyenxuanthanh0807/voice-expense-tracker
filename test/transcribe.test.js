const test = require('node:test');
const assert = require('node:assert');
const app = require('../server.js');
const { allowTranscribe, resetTranscribeLimit, TRANSCRIBE_LIMIT } = app;

test('allowTranscribe — giới hạn 30 lần/giờ', () => {
  resetTranscribeLimit('rl@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) {
    assert.ok(allowTranscribe('rl@gmail.com'), `lần ${i + 1} phải được phép`);
  }
  assert.ok(!allowTranscribe('rl@gmail.com'), 'vượt giới hạn phải bị chặn');
});

test('allowTranscribe — chặn theo từng người, không ảnh hưởng người khác', () => {
  resetTranscribeLimit('a@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) allowTranscribe('a@gmail.com');
  assert.ok(!allowTranscribe('a@gmail.com'));
  assert.ok(allowTranscribe('b@gmail.com'), 'người khác vẫn dùng được');
});

test('allowTranscribe — reset thì dùng lại được', () => {
  resetTranscribeLimit('c@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) allowTranscribe('c@gmail.com');
  assert.ok(!allowTranscribe('c@gmail.com'));
  resetTranscribeLimit('c@gmail.com');
  assert.ok(allowTranscribe('c@gmail.com'));
});

test('allowTranscribe — không phân biệt hoa thường email', () => {
  resetTranscribeLimit('RL@Gmail.COM');
  assert.ok(allowTranscribe('rl@gmail.com'));
});
