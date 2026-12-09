// =====================================================
// VOICE RECOGNITION — Web Speech API (tiếng Việt)
// =====================================================

let recognition = null;
let isRecording = false;
let currentTranscript = '';
let parsedData = null;
let manualStop = false;

// Đếm lỗi liên tiếp để tránh vòng lặp tự khởi động lại vô hạn
let errorStreak = 0;
let restartTimer = null;
const MAX_ERROR_STREAK = 3;

// ---- STT phía server (Cloudflare Whisper) ----
let serverSttEnabled = false;
let serverSttBroken = false;
let serverSttActive = false;
let transcribing = false;
let mediaStream = null;
let mediaRecorder = null;
let audioChunks = [];
let serverStopTimer = null;

async function initSttMode() {
  try {
    const r = await fetch('/api/stt-status');
    const j = await r.json();
    const canRecord = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia) &&
      !!window.MediaRecorder;
    serverSttEnabled = !!j.enabled && canRecord;
  } catch (e) {
    serverSttEnabled = false;
  }
}

function initSpeechRecognition() {
  // Micro chỉ hoạt động trong secure context (HTTPS hoặc localhost)
  const isSecure = window.isSecureContext ||
    location.hostname === 'localhost' || location.hostname === '127.0.0.1';

  if (!isSecure) {
    setStatus('⚠️ Đang mở bằng HTTP nên trình duyệt chặn micro. Hãy gõ tay bên dưới, hoặc dùng HTTPS.');
    const btn = document.getElementById('micBtn');
    if (btn) btn.disabled = true;
    return false;
  }

  const ua = navigator.userAgent || '';
  const isInApp = /FBAN|FBAV|Instagram|Zalo|Line\/|Twitter/i.test(ua);
  const isIOS = /iPad|iPhone|iPod/.test(ua);
  const isIOSChrome = isIOS && /CriOS/.test(ua);

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    const hint = isIOSChrome
      ? 'Trên iPhone, Chrome không hỗ trợ nhận giọng nói — mở bằng Safari.'
      : 'Trình duyệt không hỗ trợ nhận diện giọng nói. Dùng Chrome/Edge.';
    setStatus('⚠️ ' + hint + ' Hoặc gõ tay bên dưới.');
    const btn = document.getElementById('micBtn');
    if (btn) btn.disabled = true;
    return false;
  }

  if (isInApp) {
    setStatus('⚠️ Đang mở trong app (Messenger/Zalo). Nếu mic lỗi, mở bằng Chrome/Safari hoặc gõ tay bên dưới.');
  }

  recognition = new SR();
  recognition.lang = 'vi-VN';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 5;

  let lastConfidence = 1;

  /** Chọn phương án tốt nhất trong các kết quả ASR trả về */
  function pickBestAlternative(result) {
    let best = null;
    const count = result.length || 1;
    for (let a = 0; a < count; a++) {
      const alt = result[a];
      const raw = alt && alt.transcript ? alt.transcript : '';
      if (!raw) continue;

      const text = Parser.correctText ? Parser.correctText(raw) : raw;
      const parsed = Parser.parse(text);
      let score = (alt.confidence || 0) * 2;
      if (parsed.amount > 0) score += 3;
      if (parsed.category) score += 3;

      if (best === null || score > best.score) {
        best = { text, parsed, score, confidence: alt.confidence || 0 };
      }
    }
    return best;
  }

  function showConfidenceWarn(show) {
    const el = document.getElementById('confidenceWarn');
    if (!el) return;
    if (show) {
      el.textContent = '⚠️ Tín hiệu yếu / nơi ồn — nghe chưa chắc. Kiểm tra và sửa lại bên dưới trước khi ghi.';
      el.style.display = 'block';
    } else {
      el.style.display = 'none';
    }
  }

  recognition.onresult = (event) => {
    let interim = '';
    let final = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const res = event.results[i];
      if (!res.isFinal) {
        interim += (res[0] && res[0].transcript) || '';
        continue;
      }
      const best = pickBestAlternative(res);
      if (best) {
        final += best.text + ' ';
        lastConfidence = best.confidence;
      }
    }

    const box = document.getElementById('transcriptBox');
    box.style.display = 'block';

    if (final) {
      errorStreak = 0;                    // nghe được chữ → reset chuỗi lỗi
      currentTranscript = (currentTranscript + ' ' + final).trim();
      box.innerHTML = '<strong>Bạn nói:</strong> ' + escapeHtml(currentTranscript);
      parsedData = Parser.parse(currentTranscript);
      renderParsed(parsedData);
      showConfidenceWarn(lastConfidence > 0 && lastConfidence < 0.6);
    } else {
      box.innerHTML = '<strong>Bạn nói:</strong> ' + escapeHtml(currentTranscript) +
        ' <span class="interim">' + escapeHtml(interim) + '</span>';
    }
  };

  recognition.onerror = (event) => {
    const err = event.error;

    if (err === 'no-speech') {
      errorStreak++;
      setStatus('😅 Không nghe thấy gì, thử lại nhé...');
    } else if (err === 'aborted') {
      // người dùng tự dừng — bỏ qua
    } else if (err === 'not-allowed' || err === 'service-not-allowed') {
      setStatus('❌ Trình duyệt chặn micro. Cấp quyền micro cho trình duyệt, hoặc dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
      focusManualInput();
    } else if (err === 'audio-capture') {
      setStatus('❌ Không tìm thấy micro trên máy. Dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
      focusManualInput();
    } else if (err === 'network') {
      errorStreak++;
      setStatus('❌ Lỗi mạng khi nhận giọng nói. Kiểm tra kết nối rồi thử lại, hoặc gõ tay bên dưới.');
      focusManualInput();
    } else if (err === 'language-not-supported') {
      setStatus('❌ Trình duyệt không hỗ trợ tiếng Việt. Dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
      focusManualInput();
    } else {
      setStatus('❌ Lỗi micro: ' + err + ' — dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
      focusManualInput();
    }
  };

  recognition.onend = () => {
    // Nếu người dùng chưa bấm dừng và đang trong chế độ ghi → tự khởi động lại
    if (isRecording && !manualStop) {
      // Lỗi liên tiếp: backoff 1s → 2s, quá 3 lần thì dừng hẳn (tránh loop vô hạn)
      if (errorStreak >= MAX_ERROR_STREAK) {
        setStatus('❌ Nhận giọng nói lỗi nhiều lần. Dùng ô "⌨️ Hoặc gõ câu nói" bên dưới, hoặc bấm micro thử lại.');
        errorStreak = 0;
        manualStop = true;
        stopRecordingUI();
        focusManualInput();
        return;
      }
      const delay = errorStreak > 0 ? 1000 * Math.pow(2, errorStreak - 1) : 0;
      if (restartTimer) clearTimeout(restartTimer);
      restartTimer = setTimeout(() => {
        restartTimer = null;
        if (!isRecording || manualStop) return;
        try { recognition.start(); } catch (e) { stopRecordingUI(); }
      }, delay);
    } else {
      stopRecordingUI();
    }
  };

  return true;
}

function toggleRecording() {
  if (isRecording) stopRecording();
  else startRecording();
}

function startRecording() {
  if (serverSttEnabled && !serverSttBroken) return startServerRecording();

  if (!recognition && !initSpeechRecognition()) return;
  manualStop = false;
  errorStreak = 0;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  currentTranscript = '';
  parsedData = null;

  document.getElementById('transcriptBox').style.display = 'none';
  document.getElementById('transcriptBox').innerHTML = '';
  document.getElementById('parsedResult').style.display = 'none';
  document.getElementById('submitBtn').style.display = 'none';
  const warn = document.getElementById('confidenceWarn');
  if (warn) warn.style.display = 'none';

  try {
    recognition.start();
    isRecording = true;
    document.getElementById('micBtn').classList.add('listening');
    document.getElementById('micBtn').textContent = '⏹️';
    setStatus('🎙️ Đang ghi âm... Nói đi!');
  } catch (e) {
    console.error('start error:', e);
  }
}

/** Nói lại: dừng bản ghi hiện tại và bắt đầu lại từ đầu */
function restartRecording() {
  try { stopRecording(); } catch (e) {}
  setTimeout(() => { startRecording(); }, 400);
}

function stopRecording() {
  if (serverSttActive) { stopServerRecording(); return; }
  manualStop = true;
  isRecording = false;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  if (recognition) {
    try { recognition.stop(); } catch (e) {}
  }
  stopRecordingUI();
}

function stopRecordingUI() {
  isRecording = false;
  document.getElementById('micBtn').classList.remove('listening');
  document.getElementById('micBtn').textContent = '🎙️';
  if (currentTranscript) {
    setStatus('Đã ghi xong. Kiểm tra rồi bấm "Ghi vào Google Sheet".');
    document.getElementById('submitBtn').style.display = 'block';
  } else {
    setStatus('Nhấn nút để bắt đầu nói');
  }
}

// ================== STT phía server (Cloudflare Whisper) ==================

function resetMicButton() {
  isRecording = false;
  const micBtn = document.getElementById('micBtn');
  micBtn.classList.remove('listening');
  micBtn.textContent = '🎙️';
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
  if (!window.isSecureContext && !['localhost', '127.0.0.1'].includes(location.hostname)) {
    setStatus('⚠️ Đang mở bằng HTTP nên trình duyệt chặn micro. Hãy gõ tay bên dưới.');
    return;
  }

  try {
    mediaStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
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
    setStatus('❌ Trình duyệt không hỗ trợ thu âm. Dùng ô gõ tay bên dưới.');
    return;
  }

  audioChunks = [];
  mediaRecorder.ondataavailable = (e) => { if (e.data && e.data.size) audioChunks.push(e.data); };
  mediaRecorder.onstop = onServerRecordingStop;
  mediaRecorder.start();

  serverSttActive = true;
  isRecording = true;
  document.getElementById('micBtn').classList.add('listening');
  document.getElementById('micBtn').textContent = '⏹️';
  setStatus('🎙️ Đang ghi... nói đi!');
  serverStopTimer = setTimeout(() => stopServerRecording(), 8000);
}

function stopServerRecording() {
  clearTimeout(serverStopTimer);
  serverStopTimer = null;
  if (mediaRecorder && mediaRecorder.state !== 'inactive') {
    try { mediaRecorder.stop(); } catch (e) { serverSttActive = false; }
  } else {
    serverSttActive = false;
    isRecording = false;
    if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null; }
    resetMicButton();
  }
}

async function onServerRecordingStop() {
  clearTimeout(serverStopTimer);
  serverStopTimer = null;
  serverSttActive = false;
  isRecording = false;
  if (mediaStream) { mediaStream.getTracks().forEach(t => t.stop()); mediaStream = null; }
  resetMicButton();

  const size = audioChunks.reduce((s, b) => s + (b ? b.size : 0), 0);
  if (!size) {
    setStatus('😅 Không ghi được âm thanh, thử lại...');
    return;
  }

  transcribing = true;
  setStatus('⏳ Đang nhận diện...');
  try {
    const blob = new Blob(audioChunks, { type: (mediaRecorder && mediaRecorder.mimeType) || 'audio/webm' });
    const wav = await blobToWav16k(blob);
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
    serverSttBroken = true;
    const msg = sttClientError(e);
    setStatus('❌ ' + msg + ' Bạn gõ tay bên dưới nhé.');
    if (/mất kết nối|mạng/i.test(msg) && typeof focusManualInput === 'function') {
      focusManualInput();
    }
  } finally {
    transcribing = false;
  }
}

/** Gọi /api/transcribe, tự thử lại 1 lần nếu lỗi mạng, timeout 20 giây */
async function postTranscribe(wav) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);

  const send = () => fetch('/api/transcribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: wav,
    signal: controller.signal
  });

  try {
    try {
      return await send();
    } catch (e) {
      if (!/load failed|failed to fetch|networkerror|network request failed/i
        .test(String((e && e.message) || ''))) throw e;
      await new Promise(r => setTimeout(r, 700));
      return await send();
    }
  } finally {
    clearTimeout(timer);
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

/** Lỗi khi gọi API nhận diện → câu tiếng Việt */
function sttClientError(e) {
  const m = String((e && e.message) || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) {
    return 'Mất kết nối mạng, kiểm tra rồi thử lại.';
  }
  if (/quá chậm|timeout|abort/i.test(m)) {
    return 'Dịch vụ nhận diện phản hồi chậm, thử lại nhé.';
  }
  return m || 'Không nhận diện được giọng nói, thử lại nhé.';
}

/** Chuyển blob âm thanh (webm/mp4) thành WAV 16-bit mono 16kHz */
async function blobToWav16k(blob) {
  const buf = await blob.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const decoded = await ctx.decodeAudioData(buf);
  const rate = 16000;
  const offline = new OfflineAudioContext(1, Math.max(1, Math.ceil(decoded.duration * rate)), rate);
  const src = offline.createBufferSource();
  src.buffer = decoded;
  src.connect(offline.destination);
  src.start();
  const rendered = await offline.startRendering();
  const data = rendered.getChannelData(0);
  try { await ctx.close(); } catch (e) {}
  return encodeWav(data, rate);
}

/** Mã hoá PCM float thành file WAV 16-bit */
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

function setStatus(text) {
  document.getElementById('statusText').textContent = text;
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

document.addEventListener('DOMContentLoaded', async () => {
  await initSttMode();
  if (!serverSttEnabled) initSpeechRecognition();
});
