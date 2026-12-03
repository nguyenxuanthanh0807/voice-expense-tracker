// =====================================================
// VOICE RECOGNITION — Web Speech API (tiếng Việt)
// =====================================================

let recognition = null;
let isRecording = false;
let currentTranscript = '';
let parsedData = null;
let manualStop = false;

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

  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SR) {
    setStatus('⚠️ Trình duyệt không hỗ trợ nhận diện giọng nói. Dùng Chrome/Edge, hoặc gõ tay bên dưới.');
    document.getElementById('micBtn').disabled = true;
    return false;
  }

  recognition = new SR();
  recognition.lang = 'vi-VN';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;

  recognition.onresult = (event) => {
    let interim = '';
    let final = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const txt = event.results[i][0].transcript;
      if (event.results[i].isFinal) final += txt + ' ';
      else interim += txt;
    }

    const box = document.getElementById('transcriptBox');
    box.style.display = 'block';

    if (final) {
      currentTranscript = (currentTranscript + ' ' + final).trim();
      box.innerHTML = '<strong>Bạn nói:</strong> ' + escapeHtml(currentTranscript);
      parsedData = Parser.parse(currentTranscript);
      renderParsed(parsedData);
    } else {
      box.innerHTML = '<strong>Bạn nói:</strong> ' + escapeHtml(currentTranscript) +
        ' <span class="interim">' + escapeHtml(interim) + '</span>';
    }
  };

  recognition.onerror = (event) => {
    if (event.error === 'no-speech') {
      setStatus('😅 Không nghe thấy gì, thử lại nhé...');
    } else if (event.error === 'not-allowed') {
      setStatus('❌ Bạn cần cho phép truy cập micro.');
    } else if (event.error === 'aborted') {
      // bỏ qua
    } else {
      setStatus('❌ Lỗi: ' + event.error);
    }
  };

  recognition.onend = () => {
    // Nếu người dùng chưa bấm dừng và đang trong chế độ ghi → tự khởi động lại
    if (isRecording && !manualStop) {
      try { recognition.start(); } catch (e) { stopRecordingUI(); }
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
  if (!recognition && !initSpeechRecognition()) return;
  manualStop = false;
  currentTranscript = '';
  parsedData = null;

  document.getElementById('transcriptBox').style.display = 'none';
  document.getElementById('transcriptBox').innerHTML = '';
  document.getElementById('parsedResult').style.display = 'none';
  document.getElementById('submitBtn').style.display = 'none';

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

function stopRecording() {
  manualStop = true;
  isRecording = false;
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

function setStatus(text) {
  document.getElementById('statusText').textContent = text;
}

function escapeHtml(s) {
  return (s || '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

document.addEventListener('DOMContentLoaded', () => {
  initSpeechRecognition();
});
