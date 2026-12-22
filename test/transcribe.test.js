const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');
const app = require('../server.js');
const stt = require('../src/stt');
const { allowTranscribe, resetTranscribeLimit, TRANSCRIBE_LIMIT } = app;

test('allowTranscribe — giới hạn 30 lần/giờ', () => {
  resetTranscribeLimit('rl@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) {
    assert.ok(allowTranscribe('rl@gmail.com'), `lần ${i + 1} phải được phép`);
  }
  assert.ok(!allowTranscribe('rl@gmail.com'), 'vượt giới hạn phải bị chặn');
});

test('allowTranscribe — chặn theo từng người, không ảnh hưởng người khác', () => {
  resetTranscribeLimit('a@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) allowTranscribe('a@gmail.com');
  assert.ok(!allowTranscribe('a@gmail.com'));
  assert.ok(allowTranscribe('b@gmail.com'), 'người khác vẫn dùng được');
});

test('allowTranscribe — reset thì dùng lại được', () => {
  resetTranscribeLimit('c@gmail.com');
  for (let i = 0; i < TRANSCRIBE_LIMIT; i++) allowTranscribe('c@gmail.com');
  assert.ok(!allowTranscribe('c@gmail.com'));
  resetTranscribeLimit('c@gmail.com');
  assert.ok(allowTranscribe('c@gmail.com'));
});

test('allowTranscribe — không phân biệt hoa thường email', () => {
  resetTranscribeLimit('RL@Gmail.COM');
  assert.ok(allowTranscribe('rl@gmail.com'));
});

test('allowTranscribe — bộ nhớ theo dõi có giới hạn (không phình vô hạn)', () => {
  const { MAX_TRACKED_USERS, transcribeLogSize } = app;
  for (let i = 0; i < MAX_TRACKED_USERS + 20; i++) allowTranscribe(`u${i}@test.local`);
  assert.ok(transcribeLogSize() <= MAX_TRACKED_USERS);
  assert.ok(allowTranscribe('nguoi-moi@test.local'), 'người mới vẫn dùng được sau khi dọn');
});

test('sweepTranscribeLog — dọn sạch key đã hết hạn', () => {
  const { allowTranscribe, sweepTranscribeLog, transcribeLogSize } = app;
  const T0 = 4_102_444_800_000; // mốc cố định (1/1/2100), lớn hơn mọi mốc test trước
  allowTranscribe('sweep@test.local', T0);
  // Ở thời điểm 2 giờ sau, mọi mốc cũ đều ra khỏi cửa sổ 1 giờ
  sweepTranscribeLog(T0 + 2 * 60 * 60 * 1000);
  assert.strictEqual(transcribeLogSize(), 0);
});

test('sttErrorMessage — dịch lỗi sang tiếng Việt', () => {
  const { sttErrorMessage } = app;

  const e401 = new Error('Authentication error');
  e401.status = 401;
  assert.match(sttErrorMessage(e401), /API token không hợp lệ/);

  const e429 = new Error('rate limit');
  e429.status = 429;
  assert.match(sttErrorMessage(e429), /quá tải/);

  const eTimeout = new Error('The operation was aborted');
  eTimeout.status = 504;
  assert.match(sttErrorMessage(eTimeout), /phản hồi chậm/);

  assert.match(sttErrorMessage(new Error('fetch failed')), /Không kết nối được/);
  assert.match(sttErrorMessage(new Error('No speech detected')), /Không nghe thấy giọng nói/);
  assert.match(sttErrorMessage(new Error('lỗi lạ')), /Không nhận diện được/);
  assert.match(sttErrorMessage(null), /Không nhận diện được/);
  // không lộ message tiếng Anh gốc
  assert.ok(!/Authentication|rate limit|fetch failed/i.test(sttErrorMessage(e401)));
});

// ---------- Ép ngôn ngữ tiếng Việt (tránh nhận nhầm tiếng Hàn) ----------

test('buildSttRequest — model turbo gửi JSON + language vi', () => {
  const audio = Buffer.from([1, 2, 3, 4]);
  const req = stt.buildSttRequest(stt.DEFAULT_STT_MODEL, audio);

  assert.match(req.headers['Content-Type'], /application\/json/);
  const body = JSON.parse(req.body);
  assert.strictEqual(body.audio, audio.toString('base64'));
  assert.strictEqual(body.language, 'vi');
  assert.strictEqual(body.task, 'transcribe');
  assert.strictEqual(body.vad_filter, true);
  assert.strictEqual(body.condition_on_previous_text, false);
  assert.strictEqual(body.no_speech_threshold, 0.6);
  assert.strictEqual(body.hallucination_silence_threshold, 1.5);
  assert.match(body.initial_prompt, /tiếng Việt/);
  assert.match(body.initial_prompt, /anh trả/);
  assert.match(body.initial_prompt, /nghìn/);
});

test('buildSttRequest — model cũ gửi binary (không có tham số language)', () => {
  const audio = Buffer.from([1, 2, 3]);
  const req = stt.buildSttRequest('@cf/openai/whisper', audio);

  assert.match(req.headers['Content-Type'], /application\/octet-stream/);
  assert.strictEqual(req.body, audio);
});

test('supportsLanguage — nhận diện model turbo', () => {
  assert.ok(stt.supportsLanguage('@cf/openai/whisper-large-v3-turbo'));
  assert.ok(!stt.supportsLanguage('@cf/openai/whisper'));
  assert.ok(!stt.supportsLanguage(''));
});

test('transcribeAudio — gọi đúng model, ép language, trả text đã trim', async () => {
  const original = global.fetch;
  let captured = null;

  global.fetch = async (url, opts) => {
    captured = { url, opts };
    return { ok: true, json: async () => ({ result: { text: '  mì cay  ' } }) };
  };

  try {
    const out = await stt.transcribeAudio(Buffer.from([9, 9]));
    assert.strictEqual(out, 'mì cay');
    assert.match(captured.url, /whisper-large-v3-turbo/);
    assert.match(captured.opts.headers.Authorization, /^Bearer /);
    assert.strictEqual(JSON.parse(captured.opts.body).language, 'vi');
  } finally {
    global.fetch = original;
  }
});
