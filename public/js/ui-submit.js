// =====================================================
// UI-SUBMIT — gửi khoản đã phân tích vào Google Sheet
// =====================================================

let submitting = false;
// Chống ghi trùng khi RETRY: giữ 1 request id cho mỗi khoản.
// Chỉ sinh id mới khi form đổi (signature khác) hoặc sau khi ghi xong.
let pendingRequestId = '';
let pendingSignature = '';
let lastSubmitAmbiguous = false;

/** Gắn/bỏ lỗi inline cho 1 ô (aria-invalid + hint cạnh ô) */
function setFieldError(id, msg) {
  const input = document.getElementById(id);
  const err = document.getElementById(id + 'Error');
  if (input) {
    if (msg && typeof input.setAttribute === 'function') input.setAttribute('aria-invalid', 'true');
    else if (!msg && typeof input.removeAttribute === 'function') input.removeAttribute('aria-invalid');
  }
  if (err) {
    err.textContent = msg || '';
    err.hidden = !msg;
  }
}

function clearFieldErrors() {
  setFieldError('pDate', '');
  setFieldError('pAmount', '');
}

function failFieldValidation(id, msg, btn) {
  setFieldError(id, msg);
  showToast(msg, 'err');
  btn.textContent = 'Ghi vào Google Sheet';
  btn.disabled = false;
  submitting = false;
}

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

/** Trạng thái chống ghi trùng — lưu kèm bản nháp để giữ qua reload */
function getPendingRequestState() {
  return {
    requestId: pendingRequestId,
    signature: pendingSignature,
    ambiguous: lastSubmitAmbiguous
  };
}

function setPendingRequestState(state) {
  if (!state) return;
  pendingRequestId = typeof state.requestId === 'string' ? state.requestId : '';
  pendingSignature = typeof state.signature === 'string' ? state.signature : '';
  lastSubmitAmbiguous = state.ambiguous === true;
}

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
  btn.textContent = 'Đang ghi...';

  try {
    clearFieldErrors();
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
    const categoryVal = categoryInput ? (categoryInput.value || '').trim() : '';
    const groupVal = groupInput ? (groupInput.value || '').trim() : '';
    const payerVal = payerInput ? (payerInput.value || '').trim() : '';
    const amountVal = Number(amountInput.value) || 0;
    const noteVal = noteInput ? (noteInput.value || '').trim() : '';

    if (!amountVal && !noteVal && !categoryVal) {
      failFieldValidation('pAmount', 'Chưa có số tiền hoặc nội dung để ghi', btn);
      return;
    }
    if (!isValidDateInput(dateVal)) {
      failFieldValidation('pDate', 'Ngày không hợp lệ — dùng dạng 4/12/2026 hoặc 4/12.', btn);
      return;
    }
    if (amountVal < 0) {
      failFieldValidation('pAmount', 'Số tiền không được âm.', btn);
      return;
    }

    // Khách tự chọn bảng tuần nhưng ngày lệch tuần → KHÔNG chặn, chỉ nhắc sau
    // khi ghi (server ghi đúng bảng khách chọn khi tableManual=true).
    const mm = pickedWeekMismatch();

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
    if (mm) {
      setTimeout(() => showToast(
        `ℹ️ Đã ghi vào "${result.label || mm.label}" — lưu ý ngày ${mm.day} thuộc Tuần ` +
        `${String(mm.dateWeek).padStart(2, '0')} (vẫn ghi theo tuần đã chọn).`, 'ok'), 700);
    }
    if (result.weekAdjusted) {
      setTimeout(() => showToast(
        `📅 Ngày ${String(dateVal).split(' ')[0]} thuộc Tuần ` +
        `${String(result.weekAdjusted.to).padStart(2, '0')} — đã tự chuyển bảng.`, 'ok'), 700);
    }
    if (result.warning) {
      setTimeout(() => showToast('⚠️ ' + result.warning, 'err'), 1500);
    }
    // Cảnh báo phụ (copy công thức / tô màu / nhật ký / đọc lại lệch) — dòng đã ghi
    const warnings = Array.isArray(result.warnings) ? result.warnings : [];
    warnings.forEach((w, i) => {
      setTimeout(() => showToast('⚠️ ' + w, 'err'), 2400 + i * 1200);
    });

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
    // Lưu nháp kèm request id + cờ mơ hồ để reload vẫn không ghi trùng.
    if (typeof saveCurrentDraft === 'function') saveCurrentDraft();
    showToast('❌ ' + (timedOut
      ? 'Máy chủ phản hồi quá lâu. Bấm gửi lại — nếu khoản đã ghi, app sẽ không ghi thêm.'
      : network
        ? 'Mất kết nối mạng. Kiểm tra mạng rồi gửi lại — app sẽ không ghi trùng nếu khoản đã ghi.'
        : raw || 'Gửi thất bại, thử lại nhé.'), 'err');
    btn.textContent = 'Ghi vào Google Sheet';
    btn.disabled = false;
  } finally {
    submitting = false;
  }
}
