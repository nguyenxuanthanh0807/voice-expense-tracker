// =====================================================
// ROUTES / STT — nhận diện giọng nói qua FPT.AI
// =====================================================
const express = require('express');
const { requireLogin } = require('../auth');
const {
  FPT_STT_API_KEY, TRANSCRIBE_LIMIT, TRANSCRIBE_TIMEOUT_MS, allowTranscribe
} = require('../stt');

module.exports = function register(app) {
app.post('/api/transcribe', requireLogin, express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
  try {
    if (!FPT_STT_API_KEY) {
      return res.status(501).json({ error: 'Server chưa cấu hình FPT_STT_API_KEY.' });
    }
    if (!req.body || !req.body.length) {
      return res.status(400).json({ error: 'Thiếu file âm thanh.' });
    }
    const email = req.user ? req.user.email : '';
    if (!allowTranscribe(email)) {
      return res.status(429).json({
        error: `Vượt giới hạn ${TRANSCRIBE_LIMIT} lần nhận diện/giờ. Thử lại sau.`
      });
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TRANSCRIBE_TIMEOUT_MS);
    let j;
    try {
      const fpt = await fetch('https://api.fpt.ai/hmi/asr/general', {
        method: 'POST',
        headers: {
          api_key: FPT_STT_API_KEY,
          'Content-Type': 'application/octet-stream'
        },
        body: req.body,
        signal: ctrl.signal
      });
      j = await fpt.json().catch(() => ({}));
    } finally {
      clearTimeout(timer);
    }

    if (j.status !== 0) {
      const msg = j.status === 1
        ? 'Không nghe thấy giọng nói, thử lại nhé'
        : (j.message || 'FPT.AI tạm bận, thử lại sau');
      return res.status(502).json({ error: msg });
    }
    const transcript = (((j.hypotheses || [])[0] || {}).utterance || '').trim();
    res.json({ transcript });
  } catch (err) {
    const aborted = err.name === 'AbortError';
    console.error('Transcribe error:', err.message);
    res.status(aborted ? 504 : 500).json({
      error: aborted ? 'FPT.AI phản hồi quá chậm, thử lại nhé.' : 'Lỗi nhận diện giọng nói: ' + err.message
    });
  }
});

app.get('/api/stt-status', (req, res) => {
  res.json({ enabled: !!FPT_STT_API_KEY, provider: FPT_STT_API_KEY ? 'fpt' : null });
});
};
