// =====================================================
// UI-DRAFT — lưu nháp form ghi chi tiêu + request id chống ghi trùng
// qua reload / mất mạng / hết phiên đăng nhập.
//
// - Chỉ lưu khi form có dữ liệu thật (tránh tạo nháp rỗng).
// - Gắn với tab đang mở (sheetId); đổi tab không khôi phục nhầm.
// - Hạn nháp 7 ngày.
// =====================================================

const DRAFT_KEY = 'vet_draft_v1';
const DRAFT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
const DRAFT_VERSION = 1;
let draftTimer = null;

function draftStr(v, max) {
  const s = String(v == null ? '' : v);
  return max ? s.slice(0, max) : s;
}

function sanitizeDraft(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (Number(raw.v) !== DRAFT_VERSION) return null;
  const f = (raw.fields && typeof raw.fields === 'object') ? raw.fields : {};
  const p = (raw.pending && typeof raw.pending === 'object') ? raw.pending : {};
  const draft = {
    v: DRAFT_VERSION,
    savedAt: Number(raw.savedAt) || 0,
    sheetId: draftStr(raw.sheetId, 40),
    tableKey: draftStr(raw.tableKey, 120),
    manual: draftStr(raw.manual, 500),
    transcript: draftStr(raw.transcript, 1000),
    fields: {
      date: draftStr(f.date, 40),
      category: draftStr(f.category, 200),
      group: draftStr(f.group, 120),
      payer: f.payer === 'anh' ? 'anh' : 'em',
      amount: draftStr(f.amount, 30),
      note: draftStr(f.note, 300),
      type: f.type === 'income' ? 'income' : 'expense',
      typeSource: draftStr(f.typeSource, 30)
    },
    pending: {
      requestId: draftStr(p.requestId, 64),
      signature: draftStr(p.signature, 2000),
      ambiguous: p.ambiguous === true
    }
  };
  return draft;
}

function isDraftMeaningful(draft) {
  if (!draft) return false;
  const f = draft.fields || {};
  if (f.date || f.category || f.amount || f.note) return true;
  if (draft.manual || draft.transcript) return true;
  if (draft.pending && draft.pending.requestId) return true;
  return false;
}

function isDraftFresh(draft, now, maxAgeMs) {
  if (!draft) return false;
  const t = Number(draft.savedAt) || 0;
  if (!t) return false;
  const max = maxAgeMs == null ? DRAFT_MAX_AGE_MS : maxAgeMs;
  return (Number(now) || Date.now()) - t <= max;
}

function isDraftForSheet(draft, sheetId) {
  if (!draft) return false;
  if (!draft.sheetId || !sheetId) return true;
  return String(draft.sheetId) === String(sheetId);
}

function draftStorage(storage) {
  if (storage) return storage;
  try {
    if (typeof window !== 'undefined' && window.localStorage) return window.localStorage;
  } catch (e) { /* trình duyệt chặn localStorage */ }
  return null;
}

function loadDraft(storage) {
  const st = draftStorage(storage);
  if (!st) return null;
  try {
    const raw = st.getItem(DRAFT_KEY);
    if (!raw) return null;
    return sanitizeDraft(JSON.parse(raw));
  } catch (e) {
    return null;
  }
}

function saveDraft(draft, storage) {
  const st = draftStorage(storage);
  if (!st) return false;
  const clean = sanitizeDraft(draft);
  if (!clean || !isDraftMeaningful(clean)) return false;
  try {
    st.setItem(DRAFT_KEY, JSON.stringify(clean));
    return true;
  } catch (e) {
    return false;
  }
}

function clearDraft(storage) {
  const st = draftStorage(storage);
  if (!st) return;
  try { st.removeItem(DRAFT_KEY); } catch (e) { /* ignore */ }
}

function draftEl(id) {
  if (typeof document === 'undefined') return null;
  return document.getElementById(id);
}

function valOf(id) {
  const el = draftEl(id);
  return el ? String(el.value == null ? '' : el.value) : '';
}

function currentPendingState() {
  if (typeof getPendingRequestState === 'function') {
    try { return getPendingRequestState() || {}; } catch (e) { /* ignore */ }
  }
  return {};
}

/** Đọc form hiện tại → object nháp (chưa ghi storage) */
function captureDraft() {
  if (typeof window === 'undefined') return null;
  const tableSel = draftEl('tableSelect');
  const parsed = (typeof parsedData !== 'undefined' && parsedData) ? parsedData : null;
  const draft = {
    v: DRAFT_VERSION,
    savedAt: Date.now(),
    sheetId: String(window.CURRENT_SHEET_ID || ''),
    tableKey: tableSel ? String(tableSel.value || '') : String(window.CURRENT_TABLE_KEY || ''),
    manual: valOf('manualInput'),
    transcript: (typeof currentTranscript === 'string') ? currentTranscript : '',
    fields: {
      date: valOf('pDate'),
      category: valOf('pCategory'),
      group: valOf('pGroup'),
      payer: valOf('pPayer') === 'anh' ? 'anh' : 'em',
      amount: valOf('pAmount'),
      note: valOf('pNote'),
      type: parsed && parsed.type === 'income' ? 'income' : 'expense',
      typeSource: parsed && parsed.typeSource ? String(parsed.typeSource) : ''
    },
    pending: currentPendingState()
  };
  return sanitizeDraft(draft);
}

function saveCurrentDraft() {
  const draft = captureDraft();
  if (!draft || !isDraftMeaningful(draft)) {
    clearDraft();
    return false;
  }
  return saveDraft(draft);
}

function scheduleSaveDraft() {
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    draftTimer = null;
    saveCurrentDraft();
  }, 250);
}

function clearCurrentDraft() {
  if (draftTimer) { clearTimeout(draftTimer); draftTimer = null; }
  clearDraft();
}

/** Khôi phục form từ nháp (nếu cùng tab, còn hạn, có dữ liệu) */
function restoreCurrentDraft() {
  const draft = loadDraft();
  if (!draft || !isDraftMeaningful(draft)) return null;
  if (!isDraftFresh(draft, Date.now())) { clearDraft(); return null; }
  const sheetId = (typeof window !== 'undefined' && window.CURRENT_SHEET_ID) || '';
  if (!isDraftForSheet(draft, sheetId)) return null;

  const manualEl = draftEl('manualInput');
  if (manualEl && draft.manual) manualEl.value = draft.manual;

  const f = draft.fields || {};
  const hasForm = !!(f.date || f.category || f.amount || f.note);
  if (hasForm) {
    const tableSel = draftEl('tableSelect');
    if (tableSel && draft.tableKey &&
        Array.from(tableSel.options || []).some(o => o.value === draft.tableKey)) {
      tableSel.value = draft.tableKey;
    }
    if (typeof restoreParsedFromDraft === 'function') {
      restoreParsedFromDraft(draft);
    }
    if (typeof setPendingRequestState === 'function') {
      setPendingRequestState(draft.pending);
    }
    if (typeof showToast === 'function') {
      showToast('↩ Đã khôi phục bản nháp chưa gửi.', 'ok');
    }
  }
  return draft;
}

function initDraftAutosave() {
  if (typeof document === 'undefined') return;
  restoreCurrentDraft();
  ['pDate', 'pCategory', 'pGroup', 'pPayer', 'pAmount', 'pNote', 'manualInput']
    .forEach(id => {
      const el = draftEl(id);
      if (!el) return;
      el.addEventListener('input', scheduleSaveDraft);
      el.addEventListener('change', scheduleSaveDraft);
    });
}

if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', initDraftAutosave);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    DRAFT_KEY, DRAFT_MAX_AGE_MS, DRAFT_VERSION,
    sanitizeDraft, isDraftMeaningful, isDraftFresh, isDraftForSheet,
    loadDraft, saveDraft, clearDraft
  };
}
