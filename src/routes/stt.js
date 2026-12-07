// =====================================================
// ROUTES / STT — nhận diện giọng nói qua Cloudflare Whisper
// =====================================================
const express = require('express');
const { requireLogin } = require('../auth');
const {
  STT_ENABLED, STT_MODEL, TRANSCRIBE_LIMIT, TRANSCRIBE_TIMEOUT_MS,
  allowTranscribe, transcribeAudio, sttErrorMessage
} = require('../stt');

module.exports = function register(app) {
  app.post('/api/transcribe', requireLogin, express.raw({ type: () => true, limit: '1mb' }), async (req, res) => {
    try {
      if (!STT_ENABLED) {
        return res.status(501).json({ error: 'Server chưa cấu hình dịch vụ nhận diện giọng nói.' });
      }
      if (!req.body || !req.body.length) {
        return res.status(400).json({ error: 'Chưa nhận được âm thanh, thử nói lại.' });
      }
      const email = req.user ? req.user.email : '';
      if (!allowTranscribe(email)) {
        return res.status(429).json({
          error: `Vượt giới hạn ${TRANSCRIBE_LIMIT} lần nhận diện/giờ. Thử lại sau.`
        });
      }

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TRANSCRIBE_TIMEOUT_MS);
      let transcript;
      try {
        transcript = await transcribeAudio(req.body, ctrl.signal);
      } finally {
        clearTimeout(timer);
      }

      if (!transcript) {
        return res.status(422).json({ error: 'Không nghe thấy giọng nói, thử nói lại gần micro hơn.' });
      }
      res.json({ transcript });
    } catch (err) {
      const aborted = err.name === 'AbortError';
      console.error('Transcribe error:', err.message);
      res.status(aborted ? 504 : 502).json({
        error: aborted
          ? 'Dịch vụ nhận diện phản hồi chậm, thử lại nhé.'
          : sttErrorMessage(err)
      });
    }
  });

  app.get('/api/stt-status', (req, res) => {
    res.json({
      enabled: STT_ENABLED,
      provider: STT_ENABLED ? 'cloudflare' : null,
      model: STT_MODEL
    });
  });
};
