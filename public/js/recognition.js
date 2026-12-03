// =====================================================
// VOICE RECOGNITION - Web Speech API (tiếng Việt)
// =====================================================

let recognition = null;
let isRecording = false;
let currentTranscript = '';
let parsedData = null;

/**
 * Initialize Speech Recognition for Vietnamese
 */
function initSpeechRecognition() {
  // Check browser support
  if (!('webkitSpeechRecognition' in window) && !('SpeechRecognition' in window)) {
    showStatus('⚠️ Trình duyệt không hỗ trợ ghi âm giọng nói. Dùng Chrome hoặc Edge.');
    return false;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  recognition = new SpeechRecognition();

  // Vietnamese language
  recognition.lang = 'vi-VN';
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.maxAlternatives = 3;

  recognition.onresult = function(event) {
    let interimTranscript = '';
    let finalTranscript = '';

    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0].transcript;
      if (event.results[i].isFinal) {
        finalTranscript += transcript + ' ';
      } else {
        interimTranscript += transcript;
      }
    }

    // Show real-time interim result
    document.getElementById('transcriptBox').style.display = 'block';
    if (finalTranscript) {
      document.getElementById('transcriptBox').innerHTML = '<strong>Nhận diện xong:</strong><br>' + finalTranscript;
      currentTranscript = finalTranscript.trim();
      // Parse the final transcript
      parsedData = Parser.parse(currentTranscript);
      displayParsedData(parsedData);
    } else {
      document.getElementById('transcriptBox').innerHTML = '<em>Đang lắng nghe...</em><br>' + interimTranscript;
    }
  };

  recognition.onerror = function(event) {
    console.error('Speech error:', event.error);
    if (event.error === 'no-speech') {
      showStatus('😅 Không nghe thấy gì, hãy thử lại...');
    } else if (event.error === 'not-allowed') {
      showStatus('❌ Vui lòng cho phép truy cập micro!');
    } else {
      showStatus('❌ Lỗi: ' + event.error);
    }
    stopRecordingUI();
  };

  recognition.onend = function() {
    // Auto-restart if still recording
    if (isRecording) {
      try {
        recognition.start();
      } catch(e) {
        stopRecordingUI();
      }
    } else {
      document.getElementById('submitBtn').style.display = 'block';
    }
  };

  return true;
}

/**
 * Toggle voice recording on/off
 */
function toggleRecording() {
  if (isRecording) {
    stopRecording();
  } else {
    startRecording();
  }
}

function startRecording() {
  if (!recognition) {
    if (!initSpeechRecognition()) return;
  }

  try {
    recognition.start();
    isRecording = true;
    
    // Update UI
    document.getElementById('micBtn').classList.add('listening');
    document.getElementById('micBtn').textContent = '⏹️';
    showStatus('🎙️ Đang ghi âm... Nói đi!');
    document.getElementById('transcriptBox').style.display = 'none';
    document.getElementById('parsedResult').style.display = 'none';
    document.getElementById('submitBtn').style.display = 'none';
  } catch(e) {
    console.error('Start recording error:', e);
  }
}

function stopRecording() {
  isRecording = false;
  
  if (recognition) {
    try {
      recognition.stop();
    } catch(e) {}
  }
  
  stopRecordingUI();
}

function stopRecordingUI() {
  isRecording = false;
  document.getElementById('micBtn').classList.remove('listening');
  document.getElementById('micBtn').textContent = '🎙️';
  showStatus('Nhấn nút để bắt đầu nói');
  if (currentTranscript) {
    document.getElementById('submitBtn').style.display = 'block';
  }
}

function showStatus(text) {
  document.getElementById('statusText').textContent = text;
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', () => {
  initSpeechRecognition();
});
