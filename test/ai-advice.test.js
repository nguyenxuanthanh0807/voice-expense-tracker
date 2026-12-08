// =====================================================
// TEST AI-ADVICE — prompt + bật/tắt (không gọi mạng)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  isAiEnabled, compactFacts, buildPrompt, generateAdvice
} = require('../src/ai-advice');

const SUMMARY = {
  month: '2026-12',
  monthLabel: 'Tháng 12/2026',
  total: 1000000,
  count: 10,
  average: 100000,
  max: 300000,
  previous: { month: '2026-11', monthLabel: 'Tháng 11/2026', total: 800000, count: 8 },
  topNotes: [{ note: 'Xăng', total: 400000, count: 6 }],
  byWeek: [{ week: 1, total: 200000, count: 2 }],
  byPayer: { anh: 700000, em: 300000, unknown: 0 }
};
const INSIGHTS = [{ level: 'warn', icon: '📈', title: 'Chi tăng', text: 'Tăng 25%.' }];

function withEnv(vars, fn) {
  const old = {};
  Object.keys(vars).forEach(k => { old[k] = process.env[k]; process.env[k] = vars[k]; });
  try { return fn(); } finally {
    Object.keys(vars).forEach(k => {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    });
  }
}

test('isAiEnabled — mặc định tắt, cần cả cờ và key', () => {
  withEnv({ AI_ADVICE_ENABLED: '', AI_API_KEY: '' }, () => {
    assert.strictEqual(isAiEnabled(), false);
  });
  withEnv({ AI_ADVICE_ENABLED: 'true', AI_API_KEY: '' }, () => {
    assert.strictEqual(isAiEnabled(), false);
  });
  withEnv({ AI_ADVICE_ENABLED: 'false', AI_API_KEY: 'x' }, () => {
    assert.strictEqual(isAiEnabled(), false);
  });
  withEnv({ AI_ADVICE_ENABLED: 'true', AI_API_KEY: 'x' }, () => {
    assert.strictEqual(isAiEnabled(), true);
  });
});

test('compactFacts — chỉ gửi số liệu tổng hợp, không gửi email/tên', () => {
  const facts = compactFacts(SUMMARY, INSIGHTS);
  assert.strictEqual(facts.month, 'Tháng 12/2026');
  assert.strictEqual(facts.total, 1000000);
  assert.strictEqual(facts.topNotes.length, 1);
  assert.strictEqual(facts.rules[0].title, 'Chi tăng');
  assert.ok(!('email' in facts));
  assert.ok(!('name' in facts));
});

test('buildPrompt — có quy tắc chống bịa số và dữ liệu JSON', () => {
  const messages = buildPrompt(SUMMARY, INSIGHTS);
  assert.strictEqual(messages.length, 2);
  assert.strictEqual(messages[0].role, 'system');
  assert.match(messages[0].content, /không tự tính|không bịa số/i);
  assert.strictEqual(messages[1].role, 'user');
  assert.match(messages[1].content, /Tháng 12\/2026/);
  assert.match(messages[1].content, /1000000/);
});

test('generateAdvice — gọi đúng endpoint, gửi model/key và trim kết quả', async () => {
  const oldFetch = global.fetch;
  const old = {
    AI_ADVICE_ENABLED: process.env.AI_ADVICE_ENABLED,
    AI_API_KEY: process.env.AI_API_KEY,
    AI_BASE_URL: process.env.AI_BASE_URL,
    AI_MODEL: process.env.AI_MODEL
  };
  process.env.AI_ADVICE_ENABLED = 'true';
  process.env.AI_API_KEY = 'test-key';
  process.env.AI_BASE_URL = 'https://example.test/v1';
  process.env.AI_MODEL = 'test-model';

  let captured = null;
  global.fetch = async (url, opts) => {
    captured = { url, opts };
    return {
      ok: true,
      json: async () => ({ choices: [{ message: { content: '  Gợi ý A  ' } }] })
    };
  };

  try {
    const text = await generateAdvice(SUMMARY, INSIGHTS);
    assert.strictEqual(text, 'Gợi ý A');
    assert.strictEqual(captured.url, 'https://example.test/v1/chat/completions');
    assert.strictEqual(captured.opts.headers.Authorization, 'Bearer test-key');
    const body = JSON.parse(captured.opts.body);
    assert.strictEqual(body.model, 'test-model');
    assert.ok(Array.isArray(body.messages));
  } finally {
    global.fetch = oldFetch;
    Object.keys(old).forEach(k => {
      if (old[k] === undefined) delete process.env[k];
      else process.env[k] = old[k];
    });
  }
});

test('generateAdvice — tắt AI thì trả null, không gọi mạng', async () => {
  const old = { AI_ADVICE_ENABLED: process.env.AI_ADVICE_ENABLED, AI_API_KEY: process.env.AI_API_KEY };
  process.env.AI_ADVICE_ENABLED = '';
  process.env.AI_API_KEY = '';
  try {
    assert.strictEqual(await generateAdvice(SUMMARY, INSIGHTS), null);
  } finally {
    if (old.AI_ADVICE_ENABLED === undefined) delete process.env.AI_ADVICE_ENABLED;
    else process.env.AI_ADVICE_ENABLED = old.AI_ADVICE_ENABLED;
    if (old.AI_API_KEY === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = old.AI_API_KEY;
  }
});
