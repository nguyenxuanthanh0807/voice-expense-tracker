// =====================================================
// STT — Cloudflare Workers AI (Whisper) + giới hạn số lần gọi
// =====================================================

const { normalizeEmail } = require('./users');

const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
const STT_MODEL = process.env.STT_MODEL || '@cf/openai/whisper';
const STT_ENABLED = !!(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN);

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

/**
 * Chuyển lỗi kỹ thuật thành câu tiếng Việt cho người dùng.
 * Chi tiết gốc vẫn được log ở server để debug.
 */
function sttErrorMessage(err) {
  const m = String((err && err.message) || '');
  const status = err && err.status;

  if (status === 401 || status === 403 ||
    /unauthori[sz]ed|authentication|invalid.*(token|api)|permission|10000/i.test(m)) {
    return 'Chưa kết nối được dịch vụ nhận diện (API token không hợp lệ). Liên hệ quản trị viên.';
  }
  if (status === 429 || /rate.?limit|quota|too many/i.test(m)) {
    return 'Dịch vụ nhận diện đang quá tải, thử lại sau ít phút.';
  }
  if (status === 504 || /timeout|abort|timed out/i.test(m)) {
    return 'Dịch vụ nhận diện phản hồi chậm, thử lại nhé.';
  }
  if (/no speech|empty audio|không có âm thanh/i.test(m)) {
    return 'Không nghe thấy giọng nói, thử nói lại gần micro hơn.';
  }
  if (/fetch failed|network|ENOTFOUND|ECONNRESET|socket hang up/i.test(m)) {
    return 'Không kết nối được dịch vụ nhận diện, kiểm tra mạng rồi thử lại.';
  }
  return 'Không nhận diện được giọng nói, thử lại nhé.';
}

/**
 * Gửi audio (WAV) tới Cloudflare Workers AI — Whisper.
 * @returns {Promise<string>} transcript
 */
async function transcribeAudio(audioBuffer, signal) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/${STT_MODEL}`;
  const r = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
      'Content-Type': 'application/octet-stream'
    },
    body: audioBuffer,
    signal
  });
  const j = await r.json().catch(() => ({}));

  if (!r.ok || j.success === false) {
    const first = (j.errors && j.errors[0]) || {};
    const err = new Error(first.message || `HTTP ${r.status}`);
    err.status = r.status;
    throw err;
  }
  return String((j.result && j.result.text) || '').trim();
}

module.exports = {
  CLOUDFLARE_ACCOUNT_ID, STT_MODEL, STT_ENABLED,
  TRANSCRIBE_LIMIT, TRANSCRIBE_WINDOW_MS, TRANSCRIBE_TIMEOUT_MS,
  allowTranscribe, resetTranscribeLimit, sttErrorMessage, transcribeAudio
};
