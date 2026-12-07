// =====================================================
// STT — cấu hình FPT.AI Speech-to-Text + giới hạn số lần gọi
// =====================================================

const { normalizeEmail } = require('./users');

const FPT_STT_API_KEY = process.env.FPT_STT_API_KEY || '';
const TRANSCRIBE_LIMIT = 30;                       // lần/giờ/người
const TRANSCRIBE_WINDOW_MS = 60 * 60 * 1000;
const TRANSCRIBE_TIMEOUT_MS = 8000;
const _transcribeLog = new Map();

function allowTranscribe(email) {
  const key = normalizeEmail(email) || 'unknown';
  const now = Date.now();
  const arr = (_transcribeLog.get(key) || []).filter(t => now - t < TRANSCRIBE_WINDOW_MS);
  if (arr.length >= TRANSCRIBE_LIMIT) {
    _transcribeLog.set(key, arr);
    return false;
  }
  arr.push(now);
  _transcribeLog.set(key, arr);
  return true;
}

function resetTranscribeLimit(email) {
  _transcribeLog.delete(normalizeEmail(email) || 'unknown');
}

module.exports = {
  FPT_STT_API_KEY, TRANSCRIBE_LIMIT, TRANSCRIBE_WINDOW_MS, TRANSCRIBE_TIMEOUT_MS,
  allowTranscribe, resetTranscribeLimit
};
