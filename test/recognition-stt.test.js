const test = require('node:test');
const assert = require('node:assert');
const { isTransientSttError, sttClientError, encodeWav, formatCountdown } =
  require('../public/js/recognition-server.js');
const { isFatalMicError } = require('../public/js/recognition.js');

test('isTransientSttError — lỗi mạng/chậm là tạm thời, hết hạn mức là cố định', () => {
  assert.strictEqual(isTransientSttError('Mất kết nối mạng, kiểm tra rồi thử lại.'), true);
  assert.strictEqual(isTransientSttError('Dịch vụ nhận diện phản hồi chậm, thử lại nhé.'), true);
  assert.strictEqual(isTransientSttError('Vượt giới hạn 30 lần nhận diện/giờ. Thử lại sau.'), false);
  assert.strictEqual(isTransientSttError('Không nhận diện được giọng nói, thử lại nhé.'), false);
  assert.strictEqual(isTransientSttError(''), false);
});

test('sttClientError — dịch lỗi fetch/timeout sang câu tiếng Việt', () => {
  assert.match(sttClientError(new Error('Failed to fetch')), /Mất kết nối mạng/);
  assert.match(sttClientError(new Error('The operation was aborted')), /phản hồi chậm/);
  assert.match(sttClientError(new Error('Vượt giới hạn 30 lần')), /Vượt giới hạn/);
  assert.match(sttClientError(new Error('Unable to decode audio data')), /Không xử lý được âm thanh/);
});

test('isFatalMicError — lỗi quyền/mic phải dừng hẳn, không tự khởi động lại', () => {
  for (const e of ['not-allowed', 'service-not-allowed', 'audio-capture', 'language-not-supported']) {
    assert.strictEqual(isFatalMicError(e), true, e);
  }
  assert.strictEqual(isFatalMicError('no-speech'), false);
  assert.strictEqual(isFatalMicError('network'), false);
  assert.strictEqual(isFatalMicError('aborted'), false);
});

test('formatCountdown — hiện số giây còn lại, không âm', () => {
  assert.strictEqual(formatCountdown(8000), 'Còn 8s');
  assert.strictEqual(formatCountdown(2500), 'Còn 3s');
  assert.strictEqual(formatCountdown(0), 'Còn 0s');
  assert.strictEqual(formatCountdown(-100), 'Còn 0s');
});

test('encodeWav — tạo header WAV 16-bit mono đúng kích thước', () => {
  const buf = encodeWav([0, 0.5, -0.5, 1], 16000);
  assert.strictEqual(buf.byteLength, 44 + 4 * 2);
  const view = new DataView(buf);
  const tag = off => String.fromCharCode(view.getUint8(off), view.getUint8(off + 1),
    view.getUint8(off + 2), view.getUint8(off + 3));
  assert.strictEqual(tag(0), 'RIFF');
  assert.strictEqual(tag(8), 'WAVE');
  assert.strictEqual(tag(36), 'data');
  assert.strictEqual(view.getUint32(24, true), 16000);
});
