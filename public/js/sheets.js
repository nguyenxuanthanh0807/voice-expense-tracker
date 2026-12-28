// =====================================================
// SHEETS UI — popup "Tạo sổ mới" (owner/admin)
// =====================================================

(function () {
  'use strict';

  const el = (id) => document.getElementById(id);

  function sheetFetch(url, opts, ms) {
    if (typeof window !== 'undefined' && window.NetFetch && window.NetFetch.fetchWithTimeout) {
      return window.NetFetch.fetchWithTimeout(url, opts, ms);
    }
    return fetch(url, opts);
  }

  function showError(msg) {
    const box = el('newSheetError');
    if (!box) return;
    box.textContent = msg || '';
    box.hidden = !msg;
  }

  function preview() {
    const box = el('newSheetPreview');
    const nameEl = el('newSheetName');
    const tplEl = el('newSheetTemplate');
    if (!box || !nameEl || !tplEl) return;

    const name = String(nameEl.value || '').trim();
    if (!name) { box.textContent = ''; return; }

    if (tplEl.value === 'travel') {
      box.textContent = `Tab dữ liệu: DU LỊCH ${name}\nTab tổng kết: TỔNG KẾT ${name}`;
    } else {
      box.textContent = `Tab dữ liệu: ${name}`;
    }
  }

  let lockedScrollY = 0;
  let focusBefore = null;

  function lockBodyScroll() {
    if (document.body.classList.contains('modal-open')) return;
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.classList.add('modal-open');
  }

  function unlockBodyScroll() {
    if (!document.body.classList.contains('modal-open')) return;
    document.body.classList.remove('modal-open');
    document.body.style.top = '';
    if (lockedScrollY) window.scrollTo(0, lockedScrollY);
    lockedScrollY = 0;
  }

  function openNewSheet() {
    const modal = el('newSheetModal');
    if (!modal) return;
    focusBefore = document.activeElement;
    el('newSheetName').value = '';
    el('newSheetTemplate').value = 'travel';
    el('newSheetCreate').disabled = false;
    el('newSheetCreate').textContent = 'Tạo sổ';
    showError('');
    preview();
    modal.classList.add('show');
    lockBodyScroll();
    setTimeout(() => el('newSheetName').focus(), 50);
  }

  function closeNewSheet() {
    const modal = el('newSheetModal');
    const wasOpen = !!(modal && modal.classList.contains('show'));
    if (modal) modal.classList.remove('show');
    unlockBodyScroll();
    if (!wasOpen) return;
    const back = focusBefore || el('newSheetBtn');
    focusBefore = null;
    if (back && back.focus && document.contains(back) && back.offsetParent !== null) {
      try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  async function createNewSheet() {
    const name = String((el('newSheetName') || {}).value || '').trim();
    const template = String((el('newSheetTemplate') || {}).value || 'travel');
    if (!name) {
      showError('Nhập tên chuyến / sổ.');
      return;
    }

    const btn = el('newSheetCreate');
    btn.disabled = true;
    btn.textContent = 'Đang tạo...';
    showError('');

    try {
      const res = await sheetFetch('/api/sheets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ template, name })
      }, 30000);
      let data = {};
      try { data = await res.json(); } catch (e) { /* ignore */ }

      if (res.status === 401) { location.href = '/'; return; }
      if (!res.ok) throw new Error(data.error || 'Không tạo được sổ mới.');
      if (!data.dataSheetId) throw new Error('Không nhận được tab mới.');

      location.href = '/dashboard?sheetId=' + encodeURIComponent(data.dataSheetId);
    } catch (err) {
      showError(err.message || 'Không tạo được sổ mới.');
      btn.disabled = false;
      btn.textContent = 'Tạo sổ';
    }
  }

  async function unhideMonth(sheetId) {
    const btn = el('unhideMonthBtn');
    if (btn) { btn.disabled = true; btn.textContent = 'Đang bật...'; }
    try {
      const res = await sheetFetch('/api/unhide-month', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId })
      }, 20000);
      let data = {};
      try { data = await res.json(); } catch (e) { /* ignore */ }
      if (res.status === 401) { location.href = '/'; return; }
      if (!res.ok || !data.success) throw new Error(data.error || 'Không bật được tab tháng.');
      if (typeof showToast === 'function') showToast('✅ Đã bật tab ' + (data.title || ''), 'ok');
      setTimeout(() => location.reload(), 600);
    } catch (err) {
      if (btn) { btn.disabled = false; btn.textContent = 'Bật tab tháng'; }
      if (typeof showToast === 'function') showToast('❌ ' + (err.message || 'Không bật được tab tháng.'), 'err');
    }
  }

  window.openNewSheet = openNewSheet;
  window.closeNewSheet = closeNewSheet;
  window.createNewSheet = createNewSheet;
  window.updateNewSheetPreview = preview;
  window.unhideMonth = unhideMonth;

  document.addEventListener('keydown', (e) => {
    const modal = el('newSheetModal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeNewSheet();
    if (e.key === 'Tab' && typeof trapModalFocus === 'function') {
      trapModalFocus(modal.querySelector('.sheet-modal'), e);
    }
  });
})();
