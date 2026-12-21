// =====================================================
// AUDIO-PROCESS — cắt khoảng lặng, chuẩn hoá âm lượng, mã hoá WAV
// MODULE DÙNG CHUNG: browser window.AudioProcess + test Node (require)
// Hàm thuần, không I/O.
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.AudioProcess = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const SILENCE_DB = -120;
  const FRAME_MS = 20;

  /** RMS theo dBFS; im lặng tuyệt đối trả -120 */
  function rmsDb(samples) {
    if (!samples || !samples.length) return SILENCE_DB;
    let sum = 0;
    for (let i = 0; i < samples.length; i++) sum += samples[i] * samples[i];
    const rms = Math.sqrt(sum / samples.length);
    return rms > 0 ? Math.max(SILENCE_DB, 20 * Math.log10(rms)) : SILENCE_DB;
  }

  function frameDbs(samples, frameSize) {
    const out = [];
    for (let i = 0; i < samples.length; i += frameSize) {
      out.push(rmsDb(samples.subarray(i, Math.min(samples.length, i + frameSize))));
    }
    return out;
  }

  /**
   * Cắt khoảng lặng đầu/cuối, giữ đệm `padMs` quanh tiếng nói.
   * Không truyền thresholdDb → tự ước lượng nền ồn (10% frame nhỏ nhất + 8 dB).
   */
  function trimSilence(samples, sampleRate, opts) {
    const sr = sampleRate || 16000;
    const o = opts || {};
    if (!samples || !samples.length) return new Float32Array(0);
    const frameSize = Math.max(1, Math.round(sr * FRAME_MS / 1000));
    const dbs = frameDbs(samples, frameSize);
    const sorted = dbs.slice().sort((a, b) => a - b);
    const peak = sorted[sorted.length - 1];
    if (peak < -80) return new Float32Array(0);
    let threshold = o.thresholdDb;
    if (threshold == null) {
      const noiseFloor = sorted[Math.floor(sorted.length * 0.1)];
      threshold = Math.min(Math.max(-50, noiseFloor + 8), peak - 10);
    }
    let first = -1;
    let last = -1;
    for (let i = 0; i < dbs.length; i++) {
      if (dbs[i] >= threshold) {
        if (first < 0) first = i;
        last = i;
      }
    }
    if (first < 0) return new Float32Array(0);
    const padMs = o.padMs == null ? 150 : o.padMs;
    const pad = Math.round(sr * padMs / 1000);
    const start = Math.max(0, first * frameSize - pad);
    const end = Math.min(samples.length, (last + 1) * frameSize + pad);
    return samples.slice(start, end);
  }

  /** Có đủ tiếng nói để gửi đi nhận diện? (tránh gọi API cho clip rỗng) */
  function hasSpeech(samples, sampleRate, opts) {
    const sr = sampleRate || 16000;
    const o = opts || {};
    if (!samples || !samples.length) return false;
    const minMs = o.minMs == null ? 200 : o.minMs;
    if ((samples.length / sr) * 1000 < minMs) return false;
    if (rmsDb(samples) < (o.minDb == null ? -50 : o.minDb)) return false;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    return peak >= (o.minPeak == null ? 0.01 : o.minPeak);
  }

  /** Chuẩn hoá đỉnh về targetPeak, gain tối đa maxGain (không khuếch đại ồn quá mức) */
  function normalizePeak(samples, opts) {
    const o = opts || {};
    const target = o.targetPeak == null ? 0.89 : o.targetPeak;
    const maxGain = o.maxGain == null ? 4 : o.maxGain;
    const out = new Float32Array(samples ? samples.length : 0);
    if (!samples || !samples.length) return out;
    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    if (peak === 0) { out.set(samples); return out; }
    const gain = Math.min(target / peak, maxGain);
    for (let i = 0; i < samples.length; i++) out[i] = samples[i] * gain;
    return out;
  }

  /** Mã hoá PCM float thành file WAV 16-bit mono */
  function encodeWav(samples, sampleRate) {
    const buffer = new ArrayBuffer(44 + samples.length * 2);
    const view = new DataView(buffer);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + samples.length * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, samples.length * 2, true);
    let off = 44;
    for (let i = 0; i < samples.length; i++, off += 2) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7FFF, true);
    }
    return buffer;
  }

  return { SILENCE_DB, rmsDb, trimSilence, hasSpeech, normalizePeak, encodeWav };
});
