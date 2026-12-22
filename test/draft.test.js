// =====================================================
// TEST DRAFT — lưu nháp form ghi chi tiêu (thuần + storage giả)
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const draft = require('../public/js/ui-draft.js');

function memStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: k => m.delete(k),
    dump: () => m
  };
}

test('sanitizeDraft — chỉ nhận đúng version, chuẩn hoá field', () => {
  assert.strictEqual(draft.sanitizeDraft(null), null);
  assert.strictEqual(draft.sanitizeDraft({ v: 2 }), null);
  const d = draft.sanitizeDraft({
    v: 1, savedAt: 100, sheetId: 470002712,
    fields: { date: '4/12/2026', amount: 50000, payer: 'x', type: 'income' },
    pending: { requestId: 'req-12345678', ambiguous: true }
  });
  assert.strictEqual(d.sheetId, '470002712');
  assert.strictEqual(d.fields.amount, '50000');
  assert.strictEqual(d.fields.payer, 'em');
  assert.strictEqual(d.fields.type, 'income');
  assert.strictEqual(d.pending.requestId, 'req-12345678');
  assert.strictEqual(d.pending.ambiguous, true);
});

test('isDraftMeaningful — form rỗng / chỉ payer mặc định thì không lưu', () => {
  const empty = draft.sanitizeDraft({ v: 1, fields: { payer: 'em' } });
  assert.strictEqual(draft.isDraftMeaningful(empty), false);
  const withNote = draft.sanitizeDraft({ v: 1, fields: { note: 'mì cay' } });
  assert.strictEqual(draft.isDraftMeaningful(withNote), true);
  const withReq = draft.sanitizeDraft({ v: 1, pending: { requestId: 'req-abcdefgh' } });
  assert.strictEqual(draft.isDraftMeaningful(withReq), true);
});

test('isDraftFresh — quá 7 ngày coi như hết hạn', () => {
  const now = 1_000_000_000_000;
  const fresh = { savedAt: now - 60_000 };
  const old = { savedAt: now - draft.DRAFT_MAX_AGE_MS - 1 };
  assert.strictEqual(draft.isDraftFresh(fresh, now), true);
  assert.strictEqual(draft.isDraftFresh(old, now), false);
  assert.strictEqual(draft.isDraftFresh({ savedAt: 0 }, now), false);
});

test('isDraftForSheet — khác tab thì không khôi phục nhầm', () => {
  const d = { sheetId: '470002712' };
  assert.strictEqual(draft.isDraftForSheet(d, '470002712'), true);
  assert.strictEqual(draft.isDraftForSheet(d, 470002712), true);
  assert.strictEqual(draft.isDraftForSheet(d, '999'), false);
  assert.strictEqual(draft.isDraftForSheet({ sheetId: '' }, '999'), true);
});

test('saveDraft / loadDraft / clearDraft — lưu và đọc lại đúng dữ liệu', () => {
  const st = memStorage();
  const saved = draft.saveDraft({
    v: 1, savedAt: 1_000_000_000_000, sheetId: '470002712',
    fields: { date: '4/12/2026', amount: '50000', note: 'mì cay' },
    pending: { requestId: 'req-12345678', signature: 'sig', ambiguous: true }
  }, st);
  assert.strictEqual(saved, true);
  const loaded = draft.loadDraft(st);
  assert.ok(loaded);
  assert.strictEqual(loaded.fields.note, 'mì cay');
  assert.strictEqual(loaded.pending.requestId, 'req-12345678');
  assert.strictEqual(loaded.pending.ambiguous, true);
  draft.clearDraft(st);
  assert.strictEqual(draft.loadDraft(st), null);
});

test('saveDraft — không lưu nháp rỗng; JSON hỏng trả null', () => {
  const st = memStorage();
  assert.strictEqual(draft.saveDraft({ v: 1, fields: {} }, st), false);
  st.setItem(draft.DRAFT_KEY, '{hỏng');
  assert.strictEqual(draft.loadDraft(st), null);
});
