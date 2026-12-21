const test = require('node:test');
const assert = require('node:assert');
const AP = require('../public/js/audio-process.js');

const SR = 16000;

function sine(seconds, amp = 0.5, freq = 440) {
  const n = Math.round(seconds * SR);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = amp * Math.sin(2 * Math.PI * freq * i / SR);
  return out;
}

function concat(...parts) {
  const out = new Float32Array(parts.reduce((s, p) => s + p.length, 0));
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

test('rmsDb — im lặng trả mức đáy, sóng sin biên độ 0.5 ≈ -9 dB', () => {
  assert.strictEqual(AP.rmsDb(new Float32Array(SR)), -120);
  const db = AP.rmsDb(sine(0.2, 0.5));
  assert.ok(db > -10 && db < -8, `db=${db}`);
});

test('trimSilence — cắt khoảng lặng đầu/cuối, giữ phần tiếng nói', () => {
  const clip = concat(sine(0.2, 0), sine(0.3, 0.3), sine(0.2, 0));
  const out = AP.trimSilence(clip, SR, { thresholdDb: -40, padMs: 0 });
  assert.ok(out.length >= 0.28 * SR && out.length <= 0.32 * SR, `len=${out.length}`);
  assert.ok(Math.max(...out.subarray(0, 200).map(Math.abs)) > 0.05);
});

test('trimSilence — toàn im lặng trả mảng rỗng', () => {
  const out = AP.trimSilence(sine(0.5, 0), SR, { thresholdDb: -40, padMs: 0 });
  assert.strictEqual(out.length, 0);
});

test('hasSpeech — từ chối clip im lặng / quá ngắn, nhận clip có tiếng', () => {
  assert.strictEqual(AP.hasSpeech(sine(0.5, 0), SR), false);
  assert.strictEqual(AP.hasSpeech(sine(0.05, 0.3), SR), false);
  assert.strictEqual(AP.hasSpeech(sine(0.3, 0.3), SR), true);
});

test('normalizePeak — nâng âm lượng nhỏ lên đỉnh ~0.89, giới hạn gain tối đa', () => {
  const boosted = AP.normalizePeak(sine(0.1, 0.25));
  const peak1 = Math.max(...Array.from(boosted, Math.abs));
  assert.ok(Math.abs(peak1 - 0.89) < 0.01, `peak=${peak1}`);

  const capped = AP.normalizePeak(sine(0.1, 0.001));
  const peak2 = Math.max(...Array.from(capped, Math.abs));
  assert.ok(peak2 <= 0.0041, `peak=${peak2}`);

  const reduced = AP.normalizePeak(sine(0.1, 1.5));
  const peak3 = Math.max(...Array.from(reduced, Math.abs));
  assert.ok(Math.abs(peak3 - 0.89) < 0.01, `peak=${peak3}`);
});

test('encodeWav — xuất WAV 16-bit mono đúng kích thước', () => {
  const buf = AP.encodeWav(new Float32Array([0, 0.5, -0.5, 1]), SR);
  assert.strictEqual(buf.byteLength, 44 + 4 * 2);
});
