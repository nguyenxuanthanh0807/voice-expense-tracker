// =====================================================
// STT — Cloudflare Workers AI (Whisper) + giới hạn số lần gọi
// =====================================================

const { normalizeEmail } = require('./users');

const CLOUDFLARE_ACCOUNT_ID = process.env.CLOUDFLARE_ACCOUNT_ID || '';
const CLOUDFLARE_API_TOKEN = process.env.CLOUDFLARE_API_TOKEN || '';
// Model mặc định có tham số `language` → buộc tiếng Việt.
// Model cũ (@cf/openai/whisper) tự đoán ngôn ngữ; clip ngắn dễ ra tiếng Hàn/Nhật.
const DEFAULT_STT_MODEL = '@cf/openai/whisper-large-v3-turbo';
const STT_MODEL = process.env.STT_MODEL || DEFAULT_STT_MODEL;
const STT_LANGUAGE = process.env.STT_LANGUAGE || 'vi';
const STT_ENABLED = !!(CLOUDFLARE_ACCOUNT_ID && CLOUDFLARE_API_TOKEN);

const TRANSCRIBE_LIMIT = 30;                       // lần/giờ/người
const TRANSCRIBE_WINDOW_MS = 60 * 60 * 1000;
// turbo chậm hơn model cũ một chút; mặc định 15s (client chờ 20s).
// Có thể chỉnh qua env STT_TIMEOUT_MS (tối thiểu 3000ms).
const _sttTimeout = Number(process.env.STT_TIMEOUT_MS);
const TRANSCRIBE_TIMEOUT_MS = Number.isFinite(_sttTimeout) && _sttTimeout >= 3000
  ? _sttTimeout : 15 * 1000;
const STT_INITIAL_PROMPT =
  'Ghi chép chi tiêu bằng tiếng Việt. Ví dụ: mì cay 50 nghìn, cơm tấm 35 ngàn, ' +
  'đổ xăng 100 nghìn, cà phê 25 nghìn, trà sữa 30 nghìn, đi chợ 200 nghìn, ' +
  'tiền nhà 3 triệu, gửi xe 5 nghìn, hai mươi lăm nghìn, một trăm rưỡi, ' +
  'hai triệu rưỡi, anh trả, em trả, hôm nay, hôm qua, hôm kia.';
// Giới hạn số email được theo dõi: tránh Map phình vô hạn nếu có nhiều tài khoản.
// Lưu ý: đây là giới hạn BEST-EFFORT theo từng instance (Vercel chạy nhiều instance);
// lớp bảo vệ thật vẫn là quota của nhà cung cấp STT.
const MAX_TRACKED_USERS = 1000;
const _transcribeLog = new Map();

/** Xoá các mốc thời gian đã ra khỏi cửa sổ 1 giờ (key hết hạn thì bỏ luôn) */
function sweepTranscribeLog(now) {
  const t = now || Date.now();
  for (const [key, arr] of _transcribeLog) {
    const alive = arr.filter(ts => t - ts < TRANSCRIBE_WINDOW_MS);
    if (alive.length === 0) _transcribeLog.delete(key);
    else _transcribeLog.set(key, alive);
  }
}

/** Số email đang được theo dõi (dùng cho test/giám sát) */
function transcribeLogSize() {
  return _transcribeLog.size;
}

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

  // Vượt giới hạn bộ nhớ → dọn key hết hạn, rồi bỏ key cũ nhất (giữ key hiện tại)
  if (_transcribeLog.size > MAX_TRACKED_USERS) {
    sweepTranscribeLog(now);
    if (_transcribeLog.size > MAX_TRACKED_USERS) {
      for (const k of [..._transcribeLog.keys()]) {
        if (_transcribeLog.size <= MAX_TRACKED_USERS) break;
        if (k !== key) _transcribeLog.delete(k);
      }
    }
  }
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

/** Model có hỗ trợ tham số `language`? (whisper-large-v3-turbo) */
function supportsLanguage(model) {
  return /whisper-large|large-v3|turbo/i.test(String(model || ''));
}

/**
 * Dựng request gửi Cloudflare (hàm thuần, test được):
 *  - turbo: JSON + base64 + language "vi" (ép ngôn ngữ, tránh nhận nhầm tiếng Hàn)
 *  - legacy @cf/openai/whisper: binary (model không có tham số language)
 */
function buildSttRequest(model, audioBuffer, opts = {}) {
  const language = opts.language || STT_LANGUAGE;
  const prompt = opts.prompt == null ? STT_INITIAL_PROMPT : opts.prompt;

  if (supportsLanguage(model)) {
    return {
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        audio: Buffer.from(audioBuffer).toString('base64'),
        language,
        task: 'transcribe',
        vad_filter: true,
        condition_on_previous_text: false,
        no_speech_threshold: 0.6,
        hallucination_silence_threshold: 1.5,
        initial_prompt: prompt
      })
    };
  }

  return {
    headers: { 'Content-Type': 'application/octet-stream' },
    body: audioBuffer
  };
}

/**
 * Gửi audio (WAV) tới Cloudflare Workers AI — Whisper.
 * @returns {Promise<string>} transcript
 */
async function transcribeAudio(audioBuffer, signal) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${CLOUDFLARE_ACCOUNT_ID}/ai/run/${STT_MODEL}`;
  const req = buildSttRequest(STT_MODEL, audioBuffer);

  const r = await fetch(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${CLOUDFLARE_API_TOKEN}`,
      ...req.headers
    },
    body: req.body,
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
  DEFAULT_STT_MODEL, STT_LANGUAGE,
  TRANSCRIBE_LIMIT, TRANSCRIBE_WINDOW_MS, TRANSCRIBE_TIMEOUT_MS,
  MAX_TRACKED_USERS, sweepTranscribeLog, transcribeLogSize,
  supportsLanguage, buildSttRequest,
  allowTranscribe, resetTranscribeLimit, sttErrorMessage, transcribeAudio
};
