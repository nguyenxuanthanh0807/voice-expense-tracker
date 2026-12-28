// =====================================================
// UI-FORM — hiển thị kết quả parse, form sửa, gõ tay, quick mode
// =====================================================

// Loại dữ liệu người dùng chọn tay bằng nút 💰 Thu nhập / 💸 Chi phí
let forcedType = '';

// Ô người dùng đã sửa tay — lần parse giọng nói tiếp theo không ghi đè
const dirtyFields = {};
function bindDirtyTracking() {
  if (typeof document === 'undefined') return;
  ['pDate', 'pCategory', 'pGroup', 'pPayer', 'pAmount', 'pNote'].forEach(id => {
    const el = document.getElementById(id);
    if (!el || el.dataset.dirtyBound) return;
    el.dataset.dirtyBound = '1';
    const mark = () => { dirtyFields[id] = true; };
    el.addEventListener('input', mark);
    el.addEventListener('change', mark);
  });
}
function clearDirtyFields() {
  Object.keys(dirtyFields).forEach(k => delete dirtyFields[k]);
}
function setFieldIfClean(id, value) {
  if (dirtyFields[id]) return;
  const el = document.getElementById(id);
  if (el) el.value = value;
}
if (typeof document !== 'undefined') {
  document.addEventListener('DOMContentLoaded', bindDirtyTracking);
}

/** Module định dạng tiền dùng chung (/shared/format.js) */
function uiMoneyFormat() {
  if (typeof window !== 'undefined' && window.MoneyFormat) return window.MoneyFormat;
  if (typeof require === 'function') return require('../../shared/format.js');
  const f = new Intl.NumberFormat('vi-VN');
  return { formatNumber: n => f.format(Number(n) || 0), formatVND: n => f.format(n) + ' đ' };
}

function renderParsed(data) {
  if (!data) return;

  // Người dùng bấm nút 💰 Thu nhập / 💸 Chi phí → ép đúng loại đó
  if (forcedType) {
    data.type = forcedType;
    data.typeSource = 'keyword';
  }

  bindDirtyTracking();
  // Điền vào ô cho phép sửa trước khi ghi (bỏ qua ô người dùng đã sửa tay)
  setFieldIfClean('pDate', withTimeVN(data.date) || '');
  // Bảng có cột "Nhóm" (du lịch): Nội dung + Nhóm; bảng tuần: chỉ 1 ô Nội dung
  // Không khớp danh mục → lấy cả câu nói làm Nội dung (giống pNote bên dưới).
  setFieldIfClean('pCategory', data.category || data.note || '');
  const groupSel = document.getElementById('pGroup');
  if (groupSel) {
    const want = String(data.category || '').trim().toLowerCase();
    const hit = Array.from(groupSel.options).find(o => o.value && o.value.toLowerCase() === want);
    let groupVal = hit ? hit.value : '';
    // Chưa khớp danh mục → gợi ý Nhóm theo từ khoá trong câu nói (khách vẫn sửa được)
    if (!groupVal && typeof suggestGroup === 'function') {
      const opts = Array.from(groupSel.options)
        .map(o => o.value)
        .filter(v => v && v !== '__new_category__');
      groupVal = suggestGroup(data.note || data.category || '', opts);
    }
    setFieldIfClean('pGroup', groupVal);
  }
  setFieldIfClean('pPayer', data.payer === 'anh' ? 'anh' : 'em');
  setFieldIfClean('pAmount', data.amount ? String(data.amount) : '');
  // Ô nội dung/ghi chú duy nhất (đúng như app sẽ ghi)
  setFieldIfClean('pNote', data.category || data.note || '');

  // Tự chọn bảng phù hợp: chỉ đổi bảng khi người dùng nói rõ "thu nhập",
  // còn lại giữ nguyên bảng đang mở (tránh ghi nhầm sang Tuần 01).
  autoSelectTable(data.type, data.typeSource !== 'default', data.date);
  showParsedPanel();
  if (typeof saveCurrentDraft === 'function') saveCurrentDraft();
}

/** Hiện khung xem trước + gắn listener cho ô ngày/số tiền */
function showParsedPanel() {
  const panel = document.getElementById('parsedResult');
  if (panel) {
    panel.style.display = 'block';
    if (typeof panel.scrollIntoView === 'function') {
      const reduce = typeof window !== 'undefined' && window.matchMedia &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panel.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'nearest' });
    }
  }
  document.getElementById('submitBtn').style.display = 'block';
  const retry = document.getElementById('retryBtn');
  if (retry) retry.style.display = 'block';
  const cancel = document.getElementById('cancelBtn');
  if (cancel) cancel.style.display = 'block';
  bindDatePreview();
  bindAmountPreview();
  updateTargetPreview();
  updateAmountPreview();
}

/** Khôi phục form đã phân tích từ bản nháp (sau reload / mất mạng) */
function restoreParsedFromDraft(draft) {
  if (!draft) return;
  clearDirtyFields();
  const f = draft.fields || {};
  document.getElementById('pDate').value = f.date || '';
  const catEl = document.getElementById('pCategory');
  if (catEl) catEl.value = f.category || f.note || '';
  const groupSel = document.getElementById('pGroup');
  if (groupSel) groupSel.value = f.group || '';
  const payerSel = document.getElementById('pPayer');
  if (payerSel) payerSel.value = f.payer === 'anh' ? 'anh' : 'em';
  document.getElementById('pAmount').value = f.amount ? String(f.amount) : '';
  const noteEl = document.getElementById('pNote');
  if (noteEl) noteEl.value = f.note || f.category || '';

  if (draft.transcript) {
    const box = document.getElementById('transcriptBox');
    if (box) {
      box.innerHTML = '';
      box.style.display = 'block';
      const strong = document.createElement('strong');
      strong.textContent = 'Bạn nói: ';
      box.appendChild(strong);
      box.appendChild(document.createTextNode(draft.transcript));
    }
  }

  parsedData = {
    date: f.date || '',
    category: f.category || '',
    amount: Number(f.amount) || 0,
    payer: f.payer === 'anh' ? 'anh' : 'em',
    note: f.note || '',
    type: f.type === 'income' ? 'income' : 'expense',
    typeSource: f.typeSource || 'restored'
  };
  showParsedPanel();
}

/** Đổi ngày → chọn lại bảng tuần cho khớp */
function bindDatePreview() {
  const input = document.getElementById('pDate');
  if (!input || input.dataset.weekBound) return;
  input.addEventListener('change', () => {
    if (typeof setFieldError === 'function') setFieldError('pDate', '');
    // Khách đã chọn tay tuần thì giữ nguyên tuần đó; autoSelectTable chỉ tự
    // chọn tuần theo ngày khi chưa chọn tay (TABLE_PICKED = false).
    if (parsedData) autoSelectTable(parsedData.type, true, input.value);
    updateTargetPreview();
  });
  input.dataset.weekBound = '1';
}

/** Gắn listener 1 lần cho ô số tiền (hiện lại số sẽ ghi) */
function bindAmountPreview() {
  const input = document.getElementById('pAmount');
  if (!input || input.dataset.previewBound) return;
  input.addEventListener('input', () => {
    if (typeof setFieldError === 'function') setFieldError('pAmount', '');
    updateAmountPreview();
  });
  input.dataset.previewBound = '1';
}

/** Hiện "Sẽ ghi: 50.000 đ" để người dùng soát lại trước khi gửi */
function updateAmountPreview() {
  const input = document.getElementById('pAmount');
  const box = document.getElementById('amountPreview');
  if (!input || !box) return;
  const n = Number(input.value) || 0;
  if (!n) {
    box.style.display = 'none';
    box.textContent = '';
    box.className = 'amount-preview';
    return;
  }
  box.style.display = 'block';
  box.className = 'amount-preview' + (n < 0 ? ' bad' : '');
  box.textContent = n < 0
    ? 'Số tiền không được âm'
    : 'Sẽ ghi: ' + uiMoneyFormat().formatVND(n);
}

/** Ngày hợp lệ: 4/12, 4/12/2026, 4/12/2026 15:34 */
function isValidDateInput(s) {
  if (!s) return true;
  return /^\d{1,2}\/\d{1,2}(\/\d{2,4})?(\s+\d{1,2}:\d{2}(:\d{2})?)?$/.test(s);
}

/** "4/12/2026" → "4/12/2026 08:51" (giờ VN), giữ nguyên nếu đã có giờ */
function withTimeVN(dateStr) {
  const s = String(dateStr || '').trim();
  if (!s) return '';
  if (/\d{1,2}:\d{2}/.test(s)) return s;
  const time = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hour12: false
  }).format(new Date());
  return `${s} ${time}`;
}

function formatVND(n) {
  if (!n || n === 0) return '(chưa nhận ra số tiền)';
  return uiMoneyFormat().formatVND(n);
}

/** Xoá phần đã phân tích để tránh ghi lại lần nữa */
function resetParsedPanel() {
  if (typeof clearCurrentDraft === 'function') clearCurrentDraft();
  clearDirtyFields();
  parsedData = null;
  currentTranscript = '';
  forcedType = '';
  pendingRequestId = '';
  pendingSignature = '';
  lastSubmitAmbiguous = false;
  const submit = document.getElementById('submitBtn');
  submit.style.display = 'none';
  submit.disabled = false;
  submit.textContent = 'Ghi vào Google Sheet';
  document.getElementById('parsedResult').style.display = 'none';
  const retryBtn = document.getElementById('retryBtn');
  if (retryBtn) retryBtn.style.display = 'none';
  const cancelBtn = document.getElementById('cancelBtn');
  if (cancelBtn) cancelBtn.style.display = 'none';
  const preview = document.getElementById('amountPreview');
  if (preview) {
    preview.style.display = 'none';
    preview.textContent = '';
    preview.className = 'amount-preview';
  }
  const warn = document.getElementById('confidenceWarn');
  if (warn) warn.style.display = 'none';
  ['pDate', 'pCategory', 'pGroup', 'pAmount', 'pNote'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  document.getElementById('transcriptBox').style.display = 'none';
  document.getElementById('transcriptBox').innerHTML = '';
  document.getElementById('manualInput').value = '';
  setStatus('Nhấn nút để bắt đầu nói');
}

/** Đưa con trỏ vào ô gõ tay (khi micro không dùng được) */
function focusManualInput() {
  const el = document.getElementById('manualInput');
  if (!el) return;
  try { el.focus({ preventScroll: true }); } catch (e) { el.focus(); }
  if (el.scrollIntoView) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

/** Gõ tay câu nói (dùng khi không có micro / mở qua HTTP) */
function parseManual() {
  const input = document.getElementById('manualInput');
  const text = (input.value || '').trim();
  if (!text) {
    showToast('Nhập câu nói trước đã', 'err');
    return;
  }

  currentTranscript = text;
  const box = document.getElementById('transcriptBox');
  box.style.display = 'block';
  box.innerHTML = '<strong>Bạn nhập:</strong> ' + escapeHtml(text);

  clearDirtyFields();
  parsedData = Parser.parse(text);
  renderParsed(parsedData);
  setStatus('Đã phân tích câu gõ tay. Kiểm tra rồi bấm "Ghi vào Google Sheet".');
}

function quickMode(type) {
  forcedType = type === 'income' ? 'income' : 'expense';
  // Bấm nút = người dùng nói rõ → được đổi sang bảng đúng loại
  autoSelectTable(forcedType, true);
  updateTargetPreview();
  const examples = {
    expense: 'Ví dụ: "cơm tấm chín lăm k em trả"',
    income: 'Ví dụ: "AHA 830k" — ghi vào bảng thu nhập đang chọn'
  };
  setStatus('🎙️ ' + examples[forcedType]);
  startRecording();
}
