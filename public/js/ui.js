// =====================================================
// UI — hiển thị kết quả parse & gửi vào Google Sheet
// =====================================================

function renderParsed(data) {
  if (!data) return;

  // Người dùng bấm nút 💰 Thu nhập / 💸 Chi phí → ép đúng loại đó
  if (forcedType) {
    data.type = forcedType;
    data.typeSource = 'keyword';
  }

  // Điền vào ô cho phép sửa trước khi ghi
  document.getElementById('pDate').value = withTimeVN(data.date) || '';
  document.getElementById('pCategory').value = data.category || '';
  const groupSel = document.getElementById('pGroup');
  if (groupSel) {
    const want = String(data.category || '').trim().toLowerCase();
    const hit = Array.from(groupSel.options).find(o => o.value && o.value.toLowerCase() === want);
    groupSel.value = hit ? hit.value : '';
  }
  const payerSel = document.getElementById('pPayer');
  if (payerSel) payerSel.value = data.payer === 'anh' ? 'anh' : 'em';
  document.getElementById('pAmount').value = data.amount ? String(data.amount) : '';
  // Ghi chú mặc định = danh mục (đúng như app sẽ ghi), không có thì lấy câu nói gốc
  document.getElementById('pNote').value = data.category || data.note || '';

  // Tự chọn bảng phù hợp: chỉ đổi bảng khi người dùng nói rõ "thu nhập",
  // còn lại giữ nguyên bảng đang mở (tránh ghi nhầm sang Tuần 01).
  autoSelectTable(data.type, data.typeSource !== 'default', data.date);
  bindDatePreview();
  updateTargetPreview();

  document.getElementById('parsedResult').style.display = 'block';
  document.getElementById('submitBtn').style.display = 'block';
  const retry = document.getElementById('retryBtn');
  if (retry) retry.style.display = 'block';
  const cancel = document.getElementById('cancelBtn');
  if (cancel) cancel.style.display = 'block';

  bindAmountPreview();
  updateAmountPreview();
}

/** Đổi ngày → chọn lại bảng tuần cho khớp */
function bindDatePreview() {
  const input = document.getElementById('pDate');
  if (!input || input.dataset.weekBound) return;
  input.addEventListener('change', () => {
    // Đổi ngày → bỏ lựa chọn bảng thủ công để quay lại tự chọn tuần theo ngày.
    clearTablePicked();
    if (parsedData) autoSelectTable(parsedData.type, true, input.value);
    updateTargetPreview();
  });
  input.dataset.weekBound = '1';
}

/** Gắn listener 1 lần cho ô số tiền (hiện lại số sẽ ghi) */
function bindAmountPreview() {
  const input = document.getElementById('pAmount');
  if (!input || input.dataset.previewBound) return;
  input.addEventListener('input', updateAmountPreview);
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
    : 'Sẽ ghi: ' + new Intl.NumberFormat('vi-VN').format(n) + ' đ';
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

/** Option bảng có khớp loại dữ liệu (income / expense) không */
function optionMatchesKind(opt, wantKind) {
  if (!opt) return false;
  if (opt.dataset && opt.dataset.kind) return opt.dataset.kind === wantKind;
  return optionMatchesKindByText(opt, wantKind);
}

/** Dự phòng khi option không có data-kind: đoán theo chữ trong nhãn */
function optionMatchesKindByText(opt, wantKind) {
  const txt = String(opt.textContent || '').toLowerCase();
  return txt.includes(wantKind === 'income' ? 'thu nhập' : 'chi phí');
}

/** Loại dữ liệu của bảng đang chọn trên <select> ('' nếu không rõ) */
function selectedTableKind(sel) {
  if (!sel || !sel.options) return '';
  const opt = sel.options[sel.selectedIndex] || sel.options.find(o => o.value === sel.value);
  const kind = opt && opt.dataset ? opt.dataset.kind : '';
  return kind === 'income' || kind === 'expense' ? kind : '';
}

/**
 * `type` gửi lên server: ưu tiên loại của bảng đang chọn.
 * Ca thật: câu "AHA 830k" bị parser đoán là expense, nhưng người dùng đang mở
 * bảng thu nhập → phải gửi income, nếu không server chặn/ghi nhầm bảng.
 * Người dùng nói RÕ loại mà bảng chọn khác (vd tab không có bảng thu nhập) thì
 * giữ lời nói để server báo "chọn lại bảng", không âm thầm ghi sai loại.
 */
function pickTypeForSubmit(data, tableSelect) {
  const selected = selectedTableKind(tableSelect);
  const parsed = (data && data.type) || '';
  if (!selected) return parsed || 'expense';
  const explicit = !!data && data.typeSource !== 'default';
  if (explicit && parsed && parsed !== selected) return parsed;
  return selected;
}

/** Ngày "9/1/2027" → tuần 1..5 (Thứ 2 → CN, tuần cuối gộp tới hết tháng) */
function weekOfDate(dateStr) {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(String(dateStr || '').trim());
  if (!m) return 0;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : null;
  if (year != null && year < 100) year += 2000;
  if (!(month >= 1 && month <= 12) || day < 1) return 0;
  if (year == null) {
    // Thiếu năm → ưu tiên năm của tab đang mở (giống parser), rồi mới tới hôm nay.
    const tab = (typeof window !== 'undefined' && window.SHEET_MONTH) || null;
    if (tab && Number(tab.year) > 1900) {
      year = Number(tab.year);
    } else {
      const today = (window.SERVER_DATES && window.SERVER_DATES.today) || '';
      const y = /\/(\d{4})$/.exec(today);
      year = y ? Number(y[1]) : new Date().getFullYear();
    }
  }
  const days = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > days) return 0;
  const dow = new Date(Date.UTC(year, month - 1, 1)).getUTCDay(); // 0 = CN
  const firstSunday = dow === 0 ? 1 : 1 + (7 - dow);
  let start = 1;
  for (let week = 1; week <= 5 && start <= days; week++) {
    const to = week === 1 ? firstSunday : (week === 5 ? days : Math.min(start + 6, days));
    if (day >= start && day <= to) return week;
    start = to + 1;
  }
  return 0;
}

/**
 * Chọn bảng có kind khớp với loại dữ liệu (income / expense).
 * Nếu đang ở bảng tuần → tự chuyển sang đúng tuần của ngày ghi.
 * explicit = true (nói rõ "thu nhập" / bấm nút Thu nhập) mới được đổi loại;
 * không rõ thì GIỮ bảng người dùng đang mở — tránh ghi nhầm sang Tuần 01.
 */
function autoSelectTable(type, explicit, dateStr) {
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) return;
  const wantKind = type === 'income' ? 'income' : 'expense';
  const options = Array.from(sel.options || []);
  const current = options[sel.selectedIndex] || options.find(o => o.value === sel.value);

  // Đang ở bảng tuần → chuyển theo ngày (khớp bảng trong Sheet).
  // Khách đã tự chọn bảng/tuần (TABLE_PICKED) → giữ đúng bảng khách chọn.
  const picked = typeof window !== 'undefined' && window.TABLE_PICKED === true;
  const currentWeek = Number((current && current.dataset && current.dataset.week) || 0);
  const targetWeek = (!picked && currentWeek > 0) ? weekOfDate(dateStr) : 0;
  if (targetWeek > 0) {
    const weekOpts = options.filter(o => Number((o.dataset && o.dataset.week) || 0) === targetWeek);
    const target = weekOpts.find(o => optionMatchesKind(o, wantKind)) || weekOpts[0];
    if (target) { sel.value = target.value; return; }
  }

  // Đã chọn đúng loại (vd người dùng đang ở Tuần 03 để ghi chi phí) → giữ nguyên
  if (optionMatchesKind(current, wantKind)) return;
  if (explicit === false) return; // không có tín hiệu rõ → tôn trọng bảng đang chọn

  const pageKey = (typeof window !== 'undefined' && window.PAGE_TABLE_KEY) || '';
  const pageOpt = pageKey
    ? options.find(o => o.value === pageKey && optionMatchesKind(o, wantKind))
    : null;
  const opt = pageOpt || options.find(o => optionMatchesKind(o, wantKind));
  if (!opt) return;
  sel.value = opt.value;
}

/** Bỏ lựa chọn bảng thủ công (TABLE_PICKED) + tham số ?picked=1 trên URL */
function clearTablePicked() {
  if (typeof window !== 'undefined') window.TABLE_PICKED = false;
  try {
    if (typeof location === 'undefined' || !location.href) return;
    if (typeof URL !== 'function' || typeof history === 'undefined' ||
        typeof history.replaceState !== 'function') return;
    const url = new URL(location.href);
    if (url.searchParams.has('picked')) {
      url.searchParams.delete('picked');
      history.replaceState(null, '', url.pathname + url.search);
    }
  } catch (e) { /* trình duyệt cũ / test: bỏ qua */ }
}

/**
 * Khách tự chọn bảng tuần nhưng ngày ghi thuộc tuần khác → trả thông tin lệch,
 * null nếu khớp / không chọn tay / không phải bảng tuần.
 */
function pickedWeekMismatch() {
  const picked = typeof window !== 'undefined' && window.TABLE_PICKED === true;
  if (!picked) return null;
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) return null;
  const opt = sel.options ? (sel.options[sel.selectedIndex] || null) : null;
  const week = Number((opt && opt.dataset && opt.dataset.week) || 0);
  const dateInput = document.getElementById('pDate');
  const dateVal = (dateInput && dateInput.value) || '';
  const dateWeek = weekOfDate(dateVal);
  if (!(week > 0 && dateWeek > 0 && dateWeek !== week)) return null;
  return {
    week,
    dateWeek,
    day: String(dateVal).split(' ')[0],
    label: String((opt && opt.textContent) || '').trim()
  };
}

/** Hiện tên bảng sẽ ghi để người dùng soát trước khi bấm Ghi */
function updateTargetPreview() {
  const box = document.getElementById('writeTarget');
  if (!box) return;
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) { box.textContent = ''; return; }
  const opt = sel.options ? (sel.options[sel.selectedIndex] || null) : null;
  const label = opt ? String(opt.textContent || '').trim() : '';
  if (!label) { box.textContent = ''; return; }

  let text = `📋 Sẽ ghi vào: ${label}`;

  // Khách tự chọn tuần nhưng ngày lại thuộc tuần khác → nhắc rõ, và hỏi lại
  // trước khi ghi (xem submitToSheet).
  const mm = pickedWeekMismatch();
  if (mm) {
    text += ` · ⚠️ ngày ${mm.day} thuộc Tuần ${String(mm.dateWeek).padStart(2, '0')}`;
  }

  box.textContent = text;
}

function formatVND(n) {
  if (!n || n === 0) return '(chưa nhận ra số tiền)';
  return new Intl.NumberFormat('vi-VN').format(n) + ' đ';
}

let submitting = false;
let undoTimer = null;
// Loại dữ liệu người dùng chọn tay bằng nút 💰 Thu nhập / 💸 Chi phí
let forcedType = '';

// Chống ghi trùng khi RETRY: giữ 1 request id cho mỗi khoản.
// Chỉ sinh id mới khi form đổi (signature khác) hoặc sau khi ghi xong.
let pendingRequestId = '';
let pendingSignature = '';
let lastSubmitAmbiguous = false;

function newRequestId() {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch (e) { /* trình duyệt cũ: dùng fallback */ }
  return 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
}

// Ghi vào Sheet có thể chậm (cold start + Google API). Quá 30s thì bỏ chờ để
// nút không bị kẹt "Đang ghi..." mãi; người dùng kiểm tra lịch sử trước khi gửi lại.
const SUBMIT_TIMEOUT_MS = 30 * 1000;

async function submitToSheet() {
  if (submitting) return; // chống ghi trùng khi bấm 2 lần
  if (!parsedData) {
    showToast('Chưa có dữ liệu để gửi', 'err');
    return;
  }

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    showToast('Điện thoại đang mất mạng. Kiểm tra kết nối rồi thử lại.', 'err');
    return;
  }

  const btn = document.getElementById('submitBtn');
  submitting = true;
  btn.disabled = true;
  btn.textContent = '⏳ Đang ghi...';

  try {
    const tableSelect = document.getElementById('tableSelect');
    const sheetSelect = document.getElementById('sheetSelect');

    // Lấy giá trị người dùng đã sửa trong form
    const dateInput = document.getElementById('pDate');
    const categoryInput = document.getElementById('pCategory');
    const groupInput = document.getElementById('pGroup');
    const payerInput = document.getElementById('pPayer');
    const amountInput = document.getElementById('pAmount');
    const noteInput = document.getElementById('pNote');

    const dateVal = (dateInput.value || '').trim();
    const categoryVal = (categoryInput.value || '').trim();
    const groupVal = groupInput ? (groupInput.value || '').trim() : '';
    const payerVal = payerInput ? (payerInput.value || '').trim() : '';
    const amountVal = Number(amountInput.value) || 0;
    const noteVal = (noteInput.value || '').trim();

    if (!amountVal && !noteVal && !categoryVal) {
      showToast('Chưa có số tiền hoặc nội dung để ghi', 'err');
      btn.textContent = '📤 Ghi vào Google Sheet';
      btn.disabled = false;
      submitting = false;
      return;
    }
    if (!isValidDateInput(dateVal)) {
      throw new Error('Ngày không hợp lệ — dùng dạng 4/12/2026 hoặc 4/12.');
    }
    if (amountVal < 0) {
      throw new Error('Số tiền không được âm.');
    }

    // Khách tự chọn bảng tuần nhưng ngày lệch tuần → hỏi lại trước khi ghi
    // (server ghi đúng bảng khách chọn khi tableManual=true).
    const mm = pickedWeekMismatch();
    if (mm) {
      const ok = window.confirm(
        `Ngày ${mm.day} thuộc Tuần ${String(mm.dateWeek).padStart(2, '0')}, ` +
        `nhưng đang chọn "${mm.label}".\n\n` +
        'Bấm OK để vẫn ghi vào bảng đang chọn, Cancel để chọn lại bảng.'
      );
      if (!ok) throw new Error('Đã huỷ ghi vì bảng chọn khác tuần của ngày.');
    }

    const typeVal = pickTypeForSubmit(parsedData, tableSelect);
    const tableVal = tableSelect ? tableSelect.value : '';
    const sheetVal = sheetSelect ? sheetSelect.value : '';

    // Cùng khoản → giữ nguyên request id khi bấm gửi lại.
    // Form đổi (ngày/tiền/nội dung/bảng/tab) → sinh id mới để không nhận nhầm.
    const signature = JSON.stringify([dateVal, amountVal, noteVal, categoryVal,
      groupVal, payerVal, typeVal, tableVal, sheetVal]);
    if (!pendingRequestId || pendingSignature !== signature) {
      pendingRequestId = newRequestId();
      pendingSignature = signature;
      lastSubmitAmbiguous = false;
    }

    const payload = {
      date: withTimeVN(dateVal),
      category: groupInput ? groupVal : categoryVal,
      amount: amountVal,
      payer: payerVal,
      // Gửi đúng loại của bảng đang chọn — tránh server chặn/ghi nhầm bảng
      type: typeVal,
      note: noteVal || categoryVal,
      tableKey: tableVal,
      sheetId: sheetVal,
      // Khách tự chọn bảng/tuần → server ghi đúng bảng đó (không tự nhảy tuần)
      tableManual: typeof window !== 'undefined' && window.TABLE_PICKED === true,
      // Chống ghi trùng khi lần trước lỗi mơ hồ (timeout/mất mạng/500)
      clientRequestId: pendingRequestId,
      isRetry: lastSubmitAmbiguous
    };

    const send = async () => {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), SUBMIT_TIMEOUT_MS) : null;
      try {
        return await fetch('/api/submit-expense', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload),
          signal: ctrl ? ctrl.signal : undefined
        });
      } finally {
        if (timer) clearTimeout(timer);
      }
    };

    let res = await send();
    if (handleUnauthorized(res)) return;

    // 409: tab lệch tháng với ngày ghi, hoặc khoản vừa ghi trùng
    if (res.status === 409) {
      const conflict = await res.json().catch(() => ({}));
      if (conflict.monthMismatch) {
        const ok = window.confirm(
          conflict.error + '\n\n' + (conflict.hint || 'Vẫn ghi vào tab này?')
        );
        if (!ok) throw new Error('Đã huỷ ghi vì tab và ngày không cùng tháng.');
        payload.forceMonth = true;
      } else {
        const ok = conflict.duplicate && window.confirm(
          'Khoản này vừa được ghi cách đây ít phút (cùng nội dung và số tiền).\n\nVẫn ghi thêm một khoản nữa?'
        );
        if (!ok) throw new Error(conflict.error || 'Khoản này vừa được ghi.');
        // User xác nhận ghi thêm → khoản mới, dùng request id mới để log sạch
        pendingRequestId = newRequestId();
        pendingSignature = signature;
        payload.clientRequestId = pendingRequestId;
        payload.isRetry = false;
        payload.force = true;
      }
      res = await send();
      if (handleUnauthorized(res)) return;
    }

    const result = await res.json();
    if (!res.ok || !result.success) {
      if (res.status >= 500) lastSubmitAmbiguous = true;
      throw new Error(result.detail || result.error || 'Gửi thất bại');
    }

    // Server tìm thấy khoản đã ghi trước đó với CÙNG request id → không ghi thêm.
    if (result.duplicated) {
      showToast(`✅ Khoản này đã ghi trước đó — dòng ${result.insertedRow}. Không ghi thêm.`, 'ok');
      resetParsedPanel();
      setTimeout(() => location.reload(), 1200);
      return;
    }

    showToast(`✅ Đã ghi vào "${result.label || 'Sheet'}" — dòng ${result.insertedRow}`, 'ok');
    // Ghi xong → khoản kế tiếp quay lại tự chọn tuần theo ngày (không dính
    // lựa chọn cũ). Bảng vừa ghi vẫn đang hiện trên màn hình.
    clearTablePicked();
    if (result.weekAdjusted) {
      setTimeout(() => showToast(
        `📅 Ngày ${String(dateVal).split(' ')[0]} thuộc Tuần ` +
        `${String(result.weekAdjusted.to).padStart(2, '0')} — đã tự chuyển bảng.`, 'ok'), 700);
    }
    if (result.warning) {
      setTimeout(() => showToast('⚠️ ' + result.warning, 'err'), 1500);
    }

    // Vừa ghi sang bảng khác bảng đang xem (tự chọn thu/chi hoặc tự chuyển
    // tuần) → mở đúng bảng vừa ghi để lịch sử + cột "Ai Chi" khớp Sheet.
    const pageTableKey = window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '';
    const added = (!result.tableKey || !pageTableKey || result.tableKey === pageTableKey)
      ? appendHistoryRow(result)
      : false;
    showUndo(result);
    resetParsedPanel();

    if (!added) {
      setTimeout(() => {
        if (result.tableKey) {
          location.href = '/dashboard?sheetId=' +
            encodeURIComponent(window.CURRENT_SHEET_ID || '') +
            '&tableKey=' + encodeURIComponent(result.tableKey);
        } else {
          location.reload();
        }
      }, 1200);
    }
  } catch (err) {
    console.error(err);
    const raw = String((err && err.message) || '');
    const timedOut = (err && err.name === 'AbortError') || /abort/i.test(raw);
    const network = /load failed|failed to fetch|networkerror|network request failed/i.test(raw);
    // Timeout / mất mạng: khoản có thể ĐÃ ghi → lần gửi sau dùng cùng request id
    if (timedOut || network) lastSubmitAmbiguous = true;
    showToast('❌ ' + (timedOut
      ? 'Máy chủ phản hồi quá lâu. Bấm gửi lại — nếu khoản đã ghi, app sẽ không ghi thêm.'
      : network
        ? 'Mất kết nối mạng. Kiểm tra mạng rồi gửi lại — app sẽ không ghi trùng nếu khoản đã ghi.'
        : raw || 'Gửi thất bại, thử lại nhé.'), 'err');
    btn.textContent = '📤 Ghi vào Google Sheet';
    btn.disabled = false;
  } finally {
    submitting = false;
  }
}

/** Xoá phần đã phân tích để tránh ghi lại lần nữa */
function resetParsedPanel() {
  parsedData = null;
  currentTranscript = '';
  forcedType = '';
  pendingRequestId = '';
  pendingSignature = '';
  lastSubmitAmbiguous = false;
  const submit = document.getElementById('submitBtn');
  submit.style.display = 'none';
  submit.disabled = false;
  submit.textContent = '📤 Ghi vào Google Sheet';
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

/**
 * Dòng cần chèn trước trong bảng lịch sử (giữ đúng thứ tự dòng như Sheet).
 * Trả phần tử có data-row lớn hơn `newRow`, hoặc null nếu chèn cuối bảng.
 */
function historyInsertBefore(rows, newRow) {
  const n = Number(newRow) || 0;
  if (!(n > 0)) return null;
  return (rows || []).find(el => {
    const rn = Number(el && el.dataset && el.dataset.row);
    return rn > n;
  }) || null;
}

/** Thêm dòng vừa ghi vào bảng lịch sử, đúng thứ tự dòng như Sheet */
function appendHistoryRow(result) {
  const tbody = document.querySelector('.history-table tbody');
  const cols = window.HISTORY_COLS || [];
  const values = result.readBack || result.values || [];
  if (!tbody || cols.length === 0) return false;

  const payerCol = Number(window.PAYER_COL);
  const categoryCol = Number(window.CATEGORY_COL);
  const amountCol = Number(window.AMOUNT_COL);
  const amount = amountCol >= 0 ? Number(values[amountCol]) || 0 : 0;
  const payer = result.payer === 'anh' ? true
    : result.payer === 'em' ? false
      : values[payerCol] === true;

  const tr = document.createElement('tr');
  tr.dataset.row = String(result.insertedRow || '');
  tr.dataset.amount = String(amount);

  cols.forEach(c => {
    const td = document.createElement('td');
    if (c.i === payerCol) {
      // Giữ đúng "Ai Chi" vừa ghi (Anh/Em); không có thì mặc định Em trả
      td.className = 'payer-cell';
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'payer-check';
      cb.dataset.row = String(result.insertedRow || '');
      cb.title = 'Tích: Anh trả — Bỏ tích: Em trả';
      cb.setAttribute('aria-label', 'Anh trả');
      cb.checked = payer;
      cb.onchange = function () { togglePayer(this); };
      td.appendChild(cb);
    } else if (c.i === categoryCol) {
      const cur = String(values[c.i] || '');
      td.className = 'category-cell' + (cur ? '' : ' category-missing');
      const sel = document.createElement('select');
      sel.className = 'category-select';
      sel.dataset.row = String(result.insertedRow || '');
      sel.dataset.prev = cur;
      sel.setAttribute('aria-label', 'Nhóm');
      sel.onchange = function () { changeCategory(this); };
      const blank = document.createElement('option');
      blank.value = '';
      blank.textContent = '—';
      sel.appendChild(blank);
      const opts = window.CATEGORY_OPTIONS || [];
      opts.forEach(o => {
        const op = document.createElement('option');
        op.value = o;
        op.textContent = o;
        sel.appendChild(op);
      });
      if (cur && !opts.includes(cur)) {
        const op = document.createElement('option');
        op.value = cur;
        op.textContent = cur;
        sel.appendChild(op);
      }
      sel.value = cur;
      td.appendChild(sel);
    } else {
      td.textContent = (values[c.i] === undefined || values[c.i] === '') ? '-' : values[c.i];
    }
    tr.appendChild(td);
  });

  const by = document.createElement('td');
  by.className = 'by-cell';
  by.textContent = '—';
  tr.appendChild(by);

  const before = historyInsertBefore(Array.from(tbody.children || []), result.insertedRow);
  if (before) tbody.insertBefore(tr, before);
  else tbody.appendChild(tr);
  bumpTotals(amount, payer);
  return true;
}

/** "125000" / "125.000" → 125000 */
function parseNumText(s) {
  return Number(String(s == null ? '' : s).replace(/[^\d-]/g, '')) || 0;
}

/** 125000 → "125.000" */
function formatNumText(n) {
  return new Intl.NumberFormat('vi-VN').format(Number(n) || 0);
}

/**
 * Cập nhật dòng TỔNG dưới bảng lịch sử từ số liệu server trả về.
 * @param {{sums:Object<string,number>}} totals
 */
function applyTotals(totals) {
  if (!totals || !totals.sums) return;
  document.querySelectorAll('.history-table tfoot td.total-num').forEach(td => {
    const col = String(td.dataset.col);
    if (Object.prototype.hasOwnProperty.call(totals.sums, col)) {
      td.textContent = formatNumText(totals.sums[col]);
    }
  });
}

/**
 * Cộng/trừ 1 khoản vào dòng TỔNG (dùng khi thêm / hoàn tác 1 dòng).
 * payer = true → Anh trả; false → Em trả.
 */
function bumpTotals(delta, payer) {
  const n = Number(delta) || 0;
  if (!n) return;
  const cols = window.HISTORY_COLS || [];
  const amountCol = Number(window.AMOUNT_COL);
  document.querySelectorAll('.history-table tfoot td.total-num').forEach(td => {
    const col = Number(td.dataset.col);
    const label = (cols.find(c => c.i === col) || {}).label || '';
    const isAnh = /anh trả/i.test(label);
    const isEm = /em trả/i.test(label);
    if (col === amountCol || (payer && isAnh) || (!payer && isEm)) {
      td.textContent = formatNumText(parseNumText(td.textContent) + n);
    }
  });
}

/** Cập nhật ô Chi phí (Anh/Em trả) của 1 dòng khi vừa tích "Ai Chi" */
function applyPayerToRow(rowNo, payer) {
  const tr = document.querySelector(`.history-table tr[data-row="${rowNo}"]`);
  if (!tr) return;
  const amount = Number(tr.dataset.amount) || 0;
  const cols = window.HISTORY_COLS || [];
  cols.forEach((c, idx) => {
    const td = tr.children[idx];
    if (!td) return;
    if (/anh trả/i.test(c.label)) {
      td.textContent = payer ? String(amount) : '0';
    } else if (/em trả/i.test(c.label)) {
      td.textContent = payer ? '0' : String(amount);
    }
  });
}

/**
 * Đổi "Nhóm" của một dòng có sẵn → ghi thẳng vào cột Nhóm trong Sheet.
 */
async function changeCategory(select) {
  const row = Number(select.dataset.row);
  const category = String(select.value || '').trim();
  const prev = String(select.dataset.prev || '');
  if (!row) return;

  select.disabled = true;
  try {
    const res = await fetch('/api/set-category', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row,
        category
      })
    });
    if (handleUnauthorized(res)) return;

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || 'Không lưu được nhóm.');
    }

    select.dataset.prev = category;
    const td = select.closest('td');
    if (td) td.classList.toggle('category-missing', !category);
    showToast(`✅ Dòng ${row}: ${category || 'bỏ nhóm'}`, 'ok');
  } catch (err) {
    select.value = prev;
    showToast('❌ ' + err.message, 'err');
  } finally {
    select.disabled = false;
  }
}

/**
 * Tích / bỏ tích "Ai Chi" ngay trên app → ghi thẳng ô checkbox trong Sheet.
 * Tích = Anh trả, bỏ tích = Em trả.
 */
async function togglePayer(checkbox) {
  const row = Number(checkbox.dataset.row);
  const payer = !!checkbox.checked;
  if (!row) return;

  checkbox.disabled = true;
  try {
    const res = await fetch('/api/set-payer', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row,
        payer
      })
    });
    if (handleUnauthorized(res)) return;

    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) {
      throw new Error(data.error || data.detail || 'Không lưu được "Ai Chi"');
    }

    applyPayerToRow(row, payer);
    applyTotals(data.totals);
    showToast(payer ? '✅ Dòng ' + row + ': Anh trả' : '✅ Dòng ' + row + ': Em trả', 'ok');
  } catch (err) {
    checkbox.checked = !payer;   // trả lại trạng thái cũ
    showToast('❌ ' + err.message, 'err');
  } finally {
    checkbox.disabled = false;
  }
}

/** Hiện thanh Hoàn tác (5 phút) */
function showUndo(result) {
  const bar = document.getElementById('undoBar');
  const text = document.getElementById('undoText');
  const btn = document.getElementById('undoBtn');
  if (!bar || !result.undoToken) return;

  text.textContent = `Đã ghi dòng ${result.insertedRow}`;
  btn.disabled = false;
  btn.textContent = '↩ Hoàn tác';
  bar.dataset.token = result.undoToken;
  bar.classList.add('show');

  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => bar.classList.remove('show'), 5 * 60 * 1000);
}

/** Đóng thanh Hoàn tác (không xoá gì) */
function dismissUndo() {
  const bar = document.getElementById('undoBar');
  if (!bar) return;
  bar.classList.remove('show');
  bar.dataset.token = '';
  clearTimeout(undoTimer);
}

/** Hoàn tác: xoá dòng vừa ghi */
async function undoLast() {
  const bar = document.getElementById('undoBar');
  const btn = document.getElementById('undoBtn');
  const token = bar ? bar.dataset.token : '';
  if (!token) return;

  btn.disabled = true;
  btn.textContent = '⏳ Đang xoá...';

  try {
    const res = await fetch('/api/undo', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token })
    });
    if (handleUnauthorized(res)) return;
    const r = await res.json();
    if (!res.ok || !r.success) throw new Error(r.error || r.detail || 'Hoàn tác thất bại');

    const tbody = document.querySelector('.history-table tbody');
    // mode "fill" server trả clearedRow, mode "insert" trả deletedRow
    const rowNo = r.deletedRow || r.clearedRow;
    const tr = rowNo
      ? document.querySelector(`.history-table tr[data-row="${rowNo}"]`)
      : (tbody && tbody.firstElementChild);
    if (tr) {
      const cb = tr.querySelector('.payer-check');
      const payer = cb ? cb.checked : false;
      bumpTotals(-(Number(tr.dataset.amount) || 0), payer);
      tr.remove();
    }

    bar.classList.remove('show');
    bar.dataset.token = '';
    showToast(rowNo ? `↩ Đã hoàn tác — xoá dòng ${rowNo}` : '↩ Đã hoàn tác', 'ok');
  } catch (err) {
    showToast('❌ ' + err.message, 'err');
    btn.disabled = false;
    btn.textContent = '↩ Hoàn tác';
  }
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

/** Phiên đăng nhập hết hạn → quay về trang đăng nhập */
function handleUnauthorized(res) {
  if (res.status !== 401) return false;
  showToast('Phiên đăng nhập đã hết hạn — đang quay về trang đăng nhập…', 'err');
  setTimeout(() => { location.href = '/'; }, 1200);
  return true;
}

function showToast(msg, kind) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.className = 'toast ' + (kind === 'ok' ? 'ok' : 'err');
  el.style.display = 'block';
  el.style.animation = 'slideIn .3s ease';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

/** Chuyển sang tab (sheet) khác trong cùng Google Doc */
function switchSheet(gid) {
  if (!gid) return;
  location.href = '/dashboard?sheetId=' + encodeURIComponent(gid);
}

/**
 * Chuyển sang bảng khác trong cùng sheet.
 * picked=true: khách chọn ở ô "Bảng dữ liệu" của form ghi → ghi đúng bảng này
 * (không tự nhảy tuần theo ngày). Ô chọn ở phần lịch sử chỉ để XEM → picked=false.
 */
function switchTable(key, picked) {
  if (key == null || key === '') return;
  const gid = window.CURRENT_SHEET_ID || '';
  location.href = '/dashboard?sheetId=' + encodeURIComponent(gid) +
    '&tableKey=' + encodeURIComponent(key) + (picked ? '&picked=1' : '');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    optionMatchesKind, autoSelectTable, selectedTableKind, pickTypeForSubmit,
    updateTargetPreview, weekOfDate, pickedWeekMismatch, clearTablePicked,
    historyInsertBefore
  };
}
