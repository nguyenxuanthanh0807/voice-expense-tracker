// =====================================================
// UI-CLEAR — xoá NỘI DUNG 1 dòng trong lịch sử (giữ dòng trống)
// =====================================================
let clearingEntry = null;
let clearFocusBefore = null;

function clearFetch(url, opts, ms) {
  if (typeof NetFetch !== 'undefined' && NetFetch && NetFetch.fetchWithTimeout) {
    return NetFetch.fetchWithTimeout(url, opts, ms);
  }
  return fetch(url, opts);
}

function showClearError(msg) {
  const box = document.getElementById('clearEntryError');
  if (!box) return;
  box.textContent = msg || '';
  box.hidden = !msg;
}

function clearAmountText(n) {
  if (typeof formatNumText === 'function') return formatNumText(n);
  return String(Number(n) || 0);
}

function openClearEntry(btn) {
  const tr = btn && btn.closest ? btn.closest('tr') : null;
  if (!tr) return;
  const d = tr.dataset || {};
  const row = Number(d.row) || 0;
  if (!row) return;
  clearingEntry = {
    row,
    amount: Number(d.amount) || 0,
    payer: d.payer === 'anh'
  };
  const text = document.getElementById('clearEntryText');
  if (text) {
    let s = 'Dòng ' + row;
    if (d.note) s += ' — "' + d.note + '"';
    if (clearingEntry.amount) s += ' (' + clearAmountText(clearingEntry.amount) + ')';
    text.textContent = s;
  }
  showClearError('');
  const ok = document.getElementById('clearEntryOk');
  if (ok) { ok.disabled = false; ok.textContent = 'Xoá nội dung'; }
  clearFocusBefore = document.activeElement || btn;
  const modal = document.getElementById('clearModal');
  if (modal) modal.classList.add('show');
  const cancel = document.getElementById('clearEntryCancel');
  if (cancel && cancel.focus) {
    try { cancel.focus({ preventScroll: true }); } catch (e) { cancel.focus(); }
  }
}

function closeClearEntry() {
  const modal = document.getElementById('clearModal');
  const wasOpen = !!(modal && modal.classList.contains('show'));
  if (modal) modal.classList.remove('show');
  clearingEntry = null;
  if (!wasOpen) return;
  const back = clearFocusBefore;
  clearFocusBefore = null;
  if (back && back.focus && document.contains(back)) {
    try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

async function confirmClearEntry() {
  if (!clearingEntry) return;
  const entry = clearingEntry;
  const btn = document.getElementById('clearEntryOk');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang xoá...'; }
  showClearError('');
  try {
    const res = await clearFetch('/api/clear-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row: entry.row
      })
    }, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không xoá được nội dung dòng.');
    closeClearEntry();
    const tr = document.querySelector(`.history-table tr[data-row="${entry.row}"]`);
    if (tr) {
      if (typeof bumpTotals === 'function') bumpTotals(-entry.amount, entry.payer);
      tr.remove();
    }
    if (typeof filterHistory === 'function') filterHistory();
    if (typeof showToast === 'function') {
      showToast('🗑 Đã xoá nội dung dòng ' + entry.row + ' (giữ dòng trống)', 'ok');
    }
  } catch (err) {
    showClearError(err.message || 'Không xoá được nội dung dòng.');
    if (btn) { btn.disabled = false; btn.textContent = 'Xoá nội dung'; }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('clearModal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeClearEntry();
    if (e.key === 'Tab' && typeof trapModalFocus === 'function') {
      trapModalFocus(modal.querySelector('.sheet-modal'), e);
    }
  });
}
