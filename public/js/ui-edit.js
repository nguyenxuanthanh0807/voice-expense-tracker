// =====================================================
// UI-EDIT — sửa khoản gần đây ngay trên app (modal + gọi API)
// =====================================================
let editingEntry = null;
let editFocusBefore = null;

function editFetch(url, opts, ms) {
  if (typeof NetFetch !== 'undefined' && NetFetch && NetFetch.fetchWithTimeout) {
    return NetFetch.fetchWithTimeout(url, opts, ms);
  }
  return fetch(url, opts);
}

function showEditError(msg) {
  const box = document.getElementById('editEntryError');
  if (!box) return;
  box.textContent = msg || '';
  box.hidden = !msg;
}

function openEditEntry(btn) {
  const tr = btn && btn.closest ? btn.closest('tr') : null;
  if (!tr) return;
  const d = tr.dataset || {};
  editingEntry = {
    row: Number(d.row) || 0,
    date: d.date || '',
    note: d.note || '',
    amount: d.amount || '',
    payer: d.payer || 'em',
    category: d.category || ''
  };
  if (!editingEntry.row) return;
  const set = (id, v) => { const el = document.getElementById(id); if (el) el.value = v; };
  set('editDate', editingEntry.date);
  set('editNote', editingEntry.note);
  set('editAmount', editingEntry.amount);
  set('editPayer', editingEntry.payer === 'anh' ? 'anh' : 'em');
  set('editCategory', editingEntry.category);
  showEditError('');
  const saveBtn = document.getElementById('editEntrySave');
  if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = 'Lưu'; }
  editFocusBefore = document.activeElement || btn;
  const modal = document.getElementById('editModal');
  if (modal) modal.classList.add('show');
  const noteEl = document.getElementById('editNote');
  if (noteEl && noteEl.focus) { try { noteEl.focus({ preventScroll: true }); } catch (e) { noteEl.focus(); } }
}

function closeEditEntry() {
  const modal = document.getElementById('editModal');
  const wasOpen = !!(modal && modal.classList.contains('show'));
  if (modal) modal.classList.remove('show');
  editingEntry = null;
  if (!wasOpen) return;
  const back = editFocusBefore;
  editFocusBefore = null;
  if (back && back.focus && document.contains(back)) {
    try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

async function saveEditEntry() {
  if (!editingEntry) return;
  const get = id => { const el = document.getElementById(id); return el ? String(el.value == null ? '' : el.value).trim() : ''; };
  const dateVal = get('editDate');
  const noteVal = get('editNote');
  const amountVal = Number(get('editAmount'));
  const payerVal = get('editPayer') || 'em';
  const categoryVal = get('editCategory');
  if (!dateVal) { showEditError('Ngày không được để trống.'); return; }
  if (!isValidDateInput(dateVal)) { showEditError('Ngày không hợp lệ — dùng dạng 4/12/2026 15:34.'); return; }
  if (!Number.isFinite(amountVal) || amountVal < 0) { showEditError('Số tiền không hợp lệ.'); return; }
  if (!amountVal && !noteVal) { showEditError('Cần số tiền hoặc nội dung.'); return; }

  const btn = document.getElementById('editEntrySave');
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Đang lưu...'; }
  showEditError('');
  try {
    const res = await editFetch('/api/edit-entry', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        tableKey: window.PAGE_TABLE_KEY || window.CURRENT_TABLE_KEY || '',
        row: editingEntry.row,
        date: dateVal,
        note: noteVal,
        amount: amountVal,
        payer: payerVal,
        category: categoryVal,
        expected: {
          date: editingEntry.date,
          note: editingEntry.note,
          amount: Number(editingEntry.amount) || 0
        }
      })
    }, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không lưu được khoản sửa.');
    const rowNo = editingEntry.row;
    closeEditEntry();
    if (typeof showToast === 'function') showToast('✅ Đã sửa khoản — dòng ' + rowNo, 'ok');
    setTimeout(() => location.reload(), 700);
  } catch (err) {
    showEditError(err.message || 'Không lưu được khoản sửa.');
    if (btn) { btn.disabled = false; btn.textContent = 'Lưu'; }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('editModal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeEditEntry();
    if (e.key === 'Tab' && typeof trapModalFocus === 'function') {
      trapModalFocus(modal.querySelector('.sheet-modal'), e);
    }
  });
}
