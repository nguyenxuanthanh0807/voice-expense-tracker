// =====================================================
// VOICE RECOGNITION — Web Speech API (tiếng Việt)
// =====================================================

let recognition = null;
let isRecording = false;
let currentTranscript = '';
let parsedData = null;
let manualStop = false;
let fatalStop = false;

// Đếm lỗi liên tiếp để tránh vòng lặp tự khởi động lại vô hạn
let errorStreak = 0;
let restartTimer = null;
const MAX_ERROR_STREAK = 3;

/** Lỗi micro không thể tự phục hồi → phải dừng hẳn, không tự khởi động lại */
function isFatalMicError(err) {
  return err === 'not-allowed' || err === 'service-not-allowed' ||
    err === 'audio-capture' || err === 'language-not-supported';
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
    const stopFatal = (msg) => {
      fatalStop = true;
      manualStop = true;
      isRecording = false;
      if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
      const btn = document.getElementById('micBtn');
      if (btn) {
        btn.classList.remove('listening');
        btn.setAttribute('aria-label', 'Bắt đầu ghi âm');
        btn.setAttribute('aria-pressed', 'false');
      }
      setStatus(msg);
      focusManualInput();
    };

    if (err === 'no-speech') {
      errorStreak++;
      setStatus('😅 Không nghe thấy gì, thử lại nhé...');
    } else if (err === 'aborted') {
      // người dùng tự dừng — bỏ qua
    } else if (err === 'not-allowed' || err === 'service-not-allowed') {
      stopFatal('❌ Trình duyệt chặn micro. Cấp quyền micro cho trình duyệt, hoặc dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
    } else if (err === 'audio-capture') {
      stopFatal('❌ Không tìm thấy micro trên máy. Dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
    } else if (err === 'network') {
      errorStreak++;
      setStatus('❌ Lỗi mạng khi nhận giọng nói. Kiểm tra kết nối rồi thử lại, hoặc gõ tay bên dưới.');
      focusManualInput();
    } else if (err === 'language-not-supported') {
      stopFatal('❌ Trình duyệt không hỗ trợ tiếng Việt. Dùng ô "⌨️ Hoặc gõ câu nói" bên dưới.');
    } else {
      errorStreak++;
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
    } else if (fatalStop) {
      // Lỗi micro nghiêm trọng: giữ nguyên thông báo hướng dẫn, không ghi đè
      fatalStop = false;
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
  if (isRecording || serverSttActive ||
      (typeof transcribing !== 'undefined' && transcribing)) return;
  if (serverSttEnabled && !serverSttBroken) return startServerRecording();

  if (!recognition && !initSpeechRecognition()) return;
  manualStop = false;
  fatalStop = false;
  errorStreak = 0;
  if (restartTimer) { clearTimeout(restartTimer); restartTimer = null; }
  if (typeof clearDirtyFields === 'function') clearDirtyFields();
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
    document.getElementById('micBtn').setAttribute('aria-label', 'Dừng ghi âm');
    document.getElementById('micBtn').setAttribute('aria-pressed', 'true');
    setStatus('🎙️ Đang ghi âm... Nói đi!');
  } catch (e) {
    console.error('start error:', e);
    isRecording = false;
    manualStop = true;
    const btn = document.getElementById('micBtn');
    if (btn) {
      btn.classList.remove('listening');
      btn.setAttribute('aria-label', 'Bắt đầu ghi âm');
      btn.setAttribute('aria-pressed', 'false');
    }
    setStatus('❌ Không bắt đầu được ghi âm. Thử lại hoặc gõ tay bên dưới.');
    focusManualInput();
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
  document.getElementById('micBtn').setAttribute('aria-label', 'Bắt đầu ghi âm');
  document.getElementById('micBtn').setAttribute('aria-pressed', 'false');
  if (currentTranscript) {
    setStatus('Đã ghi xong. Kiểm tra rồi bấm "Ghi vào Google Sheet".');
    document.getElementById('submitBtn').style.display = 'block';
  } else {
    setStatus('Nhấn nút để bắt đầu nói');
  }
}

function setStatus(text) {
  document.getElementById('statusText').textContent = text;
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', async () => {
    await initSttMode();
    if (!serverSttEnabled) initSpeechRecognition();
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { isFatalMicError };
}
