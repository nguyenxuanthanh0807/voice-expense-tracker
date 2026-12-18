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
    let timedOut = false;
    let clientAborted = false;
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
      const timer = setTimeout(() => { timedOut = true; ctrl.abort(); }, TRANSCRIBE_TIMEOUT_MS);
      const onClientGone = () => {
        if (!res.writableEnded) { clientAborted = true; ctrl.abort(); }
      };
      req.on('aborted', onClientGone);
      res.on('close', onClientGone);
      let transcript;
      try {
        transcript = await transcribeAudio(req.body, ctrl.signal);
      } finally {
        clearTimeout(timer);
        req.removeListener('aborted', onClientGone);
        res.removeListener('close', onClientGone);
      }

      if (!transcript) {
        return res.status(422).json({ error: 'Không nghe thấy giọng nói, thử nói lại gần micro hơn.' });
      }
      res.json({ transcript });
    } catch (err) {
      const aborted = err.name === 'AbortError' ||
        /aborted|abort/i.test(String((err && err.message) || ''));
      if (clientAborted) {
        // Client tự huỷ (đóng trang / timeout phía trình duyệt) — không phải lỗi server
        if (!res.headersSent) return;
        console.warn('[stt] client aborted', req.id || '-');
        return;
      }
      if (aborted || timedOut) {
        console.warn('[stt] timeout/abort', req.id || '-', err && err.message);
      } else {
        console.error('[stt]', req.id || '-', err && err.message);
      }
      if (res.headersSent) return;
      res.status(aborted || timedOut ? 504 : 502).json({
        error: aborted || timedOut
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
