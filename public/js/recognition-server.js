// =====================================================
// RECOGNITION-SERVER — STT phía server (Cloudflare Whisper)
// + thu âm MediaRecorder, chuyển WAV, gọi /api/transcribe
// =====================================================

const AudioProc = (typeof AudioProcess !== 'undefined' && AudioProcess) ||
  (typeof require === 'function' ? require('./audio-process.js') : null);

// ---- STT phía server (Cloudflare Whisper) ----
let serverSttEnabled = false;
let serverSttBroken = false;
let serverSttActive = false;
let transcribing = false;
let mediaStream = null;
let mediaRecorder = null;
let audioChunks = [];
let serverStopTimer = null;
let serverCountdownTimer = null;
const SERVER_RECORD_MS = 8000;

async function initSttMode() {
  try {
    const fetcher = (typeof NetFetch !== 'undefined' && NetFetch && NetFetch.fetchWithTimeout)
      ? NetFetch.fetchWithTimeout : fetch;
    const r = await fetcher('/api/stt-status', {}, 5000);
    if (!r.ok) throw new Error('stt-status ' + r.status);
    const j = await r.json();
    const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      !!window.MediaRecorder;
    serverSttEnabled = !!j.enabled && canRecord;
  } catch (e) {
    serverSttEnabled = false;
  }
}

// ================== STT phía server (Cloudflare Whisper) ==================

function stopMediaStream() {
  if (mediaStream) {
    try { mediaStream.getTracks().forEach(t => t.stop()); } catch (e) {}
    mediaStream = null;
  }
}

function resetMicButton() {
  isRecording = false;
  stopCountdown();
  const micBtn = document.getElementById('micBtn');
  if (micBtn) {
    micBtn.classList.remove('listening');
    micBtn.setAttribute('aria-label', 'Bắt đầu ghi âm');
    micBtn.setAttribute('aria-pressed', 'false');
  }
}

/** Chuỗi đếm ngược còn lại (vd "Còn 5s") */
function formatCountdown(remainingMs) {
  return 'Còn ' + Math.max(0, Math.ceil(remainingMs / 1000)) + 's';
}

function stopCountdown() {
  if (serverCountdownTimer) {
    clearInterval(serverCountdownTimer);
    serverCountdownTimer = null;
  }
  const el = document.getElementById('recordingTimer');
  if (el) { el.style.display = 'none'; el.textContent = ''; }
}

function startCountdown(ms) {
  stopCountdown();
  const el = document.getElementById('recordingTimer');
  if (!el) return;
  const end = Date.now() + ms;
  const tick = () => {
    el.style.display = 'block';
    el.textContent = formatCountdown(end - Date.now());
  };
  tick();
  serverCountdownTimer = setInterval(tick, 250);
}

function pickRecorderMime() {
  if (!window.MediaRecorder || !MediaRecorder.isTypeSupported) return '';
  const list = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];
  for (const m of list) {
    try { if (MediaRecorder.isTypeSupported(m)) return m; } catch (e) {}
  }
  return '';
}

async function startServerRecording() {
  if (transcribing) {
    setStatus('⏳ Đang nhận diện bản trước...');
    return;
  }
  if (serverSttActive || isRecording) return;
  if (!window.isSecureContext && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    setStatus('⚠️ Đang mở bằng HTTP nên trình duyệt chặn micro. Hãy gõ tay bên dưới.');
    return;
  }

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true, noiseSuppression: true, autoGainControl: true,
        channelCount: { ideal: 1 }
      }
    });
  } catch (e) {
    setStatus('❌ ' + micErrorMessage(e) + ' Hoặc dùng ô "⌨️ Gõ câu nói" bên dưới.');
    focusManualInput();
    return;
  }

  const mime = pickRecorderMime();
  try {
    mediaRecorder = mime
      ? new MediaRecorder(mediaStream, { mimeType: mime })
      : new MediaRecorder(mediaStream);
  } catch (e) {
    stopMediaStream();
    setStatus('❌ Trình duyệt không hỗ trợ thu âm. Dùng ô gõ tay bên dưới.');
    focusManualInput();
    return;
  }

  audioChunks = [];
  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) audioChunks.push(e.data); };
  mediaRecorder.onstop = onServerRecordingStop;
  mediaRecorder.onerror = () => {
    stopMediaStream();
    resetMicButton();
    serverSttActive = false;
    setStatus('❌ Lỗi thu âm. Thử lại hoặc gõ tay bên dưới.');
    focusManualInput();
  };
  try {
    mediaRecorder.start();
  } catch (e) {
    stopMediaStream();
    mediaRecorder = null;
    setStatus('❌ Không bắt đầu thu âm được. Thử lại hoặc gõ tay bên dưới.');
    focusManualInput();
    return;
  }

  if (typeof clearDirtyFields === 'function') clearDirtyFields();
  const oldTranscript = document.getElementById('transcriptBox');
  if (oldTranscript) { oldTranscript.style.display = 'none'; oldTranscript.innerHTML = ''; }
  const oldParsed = document.getElementById('parsedResult');
  if (oldParsed) oldParsed.style.display = 'none';
  const oldSubmit = document.getElementById('submitBtn');
  if (oldSubmit) oldSubmit.style.display = 'none';

  serverSttActive = true;
  isRecording = true;
  const micBtn = document.getElementById('micBtn');
  if (micBtn) {
    micBtn.classList.add('listening');
    micBtn.setAttribute('aria-label', 'Dừng ghi âm');
    micBtn.setAttribute('aria-pressed', 'true');
  }
  setStatus('🎙️ Đang ghi... nói đi!');
  startCountdown(SERVER_RECORD_MS);
  serverStopTimer = setTimeout(() => stopServerRecording(), SERVER_RECORD_MS);
}

function stopServerRecording() {
  clearTimeout(serverStopTimer);
  serverStopTimer = null;
  stopCountdown();
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try { mediaRecorder.stop(); } catch (e) { serverSttActive = false; stopMediaStream(); resetMicButton(); }
  } else {
    serverSttActive = false;
    isRecording = false;
    stopMediaStream();
    resetMicButton();
  }
}

async function onServerRecordingStop() {
  clearTimeout(serverStopTimer);
  serverStopTimer = null;
  stopCountdown();
  serverSttActive = false;
  isRecording = false;
  stopMediaStream();
  resetMicButton();

  const size = audioChunks.reduce((s, b) => s + (b ? b.size : 0), 0);
  if (!size) {
    setStatus('😅 Không ghi được âm thanh, thử lại...');
    return;
  }

  transcribing = true;
  const micBtnBusy = document.getElementById('micBtn');
  if (micBtnBusy) micBtnBusy.disabled = true;
  setStatus('⏳ Đang nhận diện...');
  try {
    const blob = new Blob(audioChunks, { type: (mediaRecorder && mediaRecorder.mimeType) || 'audio/webm' });
    const wav = await blobToWav16k(blob);
    if (!wav) {
      setStatus('😅 Không nghe thấy giọng nói, nói lại gần micro hơn...');
      return;
    }
    const r = await postTranscribe(wav);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(r)) return;

    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Nhận diện thất bại');

    const text = (j.transcript || '').trim();
    if (!text) {
      setStatus('😅 Không nghe thấy gì, thử lại...');
      return;
    }

    currentTranscript = text;
    const box = document.getElementById('transcriptBox');
    box.style.display = 'block';
    box.innerHTML = '<strong>Bạn nói:</strong> ' + escapeHtml(text);
    parsedData = Parser.parse(text);
    renderParsed(parsedData);
    setStatus('Đã ghi xong. Kiểm tra rồi bấm "Ghi vào Google Sheet".');
  } catch (e) {
    const msg = sttClientError(e);
    const transient = isTransientSttError(msg);
    if (!transient) serverSttBroken = true;   // hết hạn mức/lỗi cố định → lần sau dùng Web Speech
    const canWebSpeech = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
    const hint = transient
      ? 'Bấm mic thử lại hoặc gõ tay bên dưới.'
      : (canWebSpeech
        ? 'Bấm mic lại để dùng nhận diện của trình duyệt hoặc gõ tay bên dưới.'
        : 'Bạn gõ tay bên dưới nhé.');
    setStatus('❌ ' + msg + ' ' + hint);
    if (transient && /mất kết nối|mạng/i.test(msg) && typeof focusManualInput === 'function') {
      focusManualInput();
    }
  } finally {
    transcribing = false;
    const micBtnDone = document.getElementById('micBtn');
    if (micBtnDone) micBtnDone.disabled = false;
  }
}

/** Gọi /api/transcribe, tự thử lại 1 lần nếu lỗi mạng, mỗi lần timeout 20 giây */
async function postTranscribe(wav) {
  const sendOnce = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 20000);
    try {
      return await fetch('/api/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream' },
        body: wav,
        signal: controller.signal
      });
    } finally {
      clearTimeout(timer);
    }
  };

  try {
    return await sendOnce();
  } catch (e) {
    if (!/load failed|failed to fetch|networkerror|network request failed/i
      .test(String((e && e.message) || ''))) throw e;
    await new Promise(r => setTimeout(r, 700));
    return await sendOnce();
  }
}

/** Lỗi micro (DOMException) → câu tiếng Việt */
function micErrorMessage(e) {
  const name = (e && e.name) || '';
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'Bạn chưa cho phép dùng micro. Vào Cài đặt trình duyệt → cấp quyền Micro rồi thử lại.';
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
    return 'Không tìm thấy micro trên máy.';
  }
  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return 'Micro đang bị ứng dụng khác sử dụng. Tắt ứng dụng đó rồi thử lại.';
  }
  if (name === 'OverconstrainedError') {
    return 'Micro không hỗ trợ cấu hình thu âm này.';
  }
  if (name === 'AbortError') {
    return 'Không mở được micro, thử lại nhé.';
  }
  return 'Không mở được micro. Kiểm tra quyền micro của trình duyệt.';
}

/** Lỗi tạm thời (mạng/chậm) → lần sau vẫn thử server STT; lỗi hạn mức → chuyển fallback */
function isTransientSttError(msg) {
  return /mất kết nối mạng|phản hồi chậm|quá chậm|timeout|abort|failed to fetch|networkerror|load failed|network request failed/i
    .test(String(msg || ''));
}

/** Lỗi khi gọi API nhận diện → câu tiếng Việt */
function sttClientError(e) {
  const m = String((e && e.message) || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) {
    return 'Mất kết nối mạng, kiểm tra rồi thử lại.';
  }
  if (/quá chậm|timeout|abort/i.test(m)) {
    return 'Dịch vụ nhận diện phản hồi chậm, thử lại nhé.';
  }
  if (/decode|audio data|not supported|NotSupportedError|encoding/i.test(m)) {
    return 'Không xử lý được âm thanh ghi âm trên trình duyệt này. Thử lại hoặc gõ tay bên dưới.';
  }
  return m || 'Không nhận diện được giọng nói, thử lại nhé.';
}

/**
 * Chuyển blob âm thanh (webm/mp4) thành WAV 16-bit mono 16kHz:
 * lọc ù tần số thấp → cắt khoảng lặng → chuẩn hoá âm lượng.
 * Trả null nếu không có tiếng nói (không gọi API, khỏi tốn quota).
 */
async function blobToWav16k(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await ctx.decodeAudioData(buf);
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  const hp = offline.createBiquadFilter();
  hp.type = 'highpass';
  hp.frequency.value = 80;
  src.connect(hp);
  hp.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  let data = rendered.getChannelData(0);
  try { await ctx.close(); } catch (e) {}
  data = AudioProc.trimSilence(data, rate);
  if (!AudioProc.hasSpeech(data, rate)) return null;
  data = AudioProc.normalizePeak(data);
  return AudioProc.encodeWav(data, rate);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { isTransientSttError, sttClientError, formatCountdown, encodeWav: AudioProc.encodeWav };
}
