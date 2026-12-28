// =====================================================
// UI-SHARE — chia sẻ 1 sổ cho 1 email (modal + gọi API)
// =====================================================
let shareFocusBefore = null;

function shareFetch(url, opts, ms) {
  if (typeof NetFetch !== 'undefined' && NetFetch && NetFetch.fetchWithTimeout) {
    return NetFetch.fetchWithTimeout(url, opts, ms);
  }
  return fetch(url, opts);
}

function showShareError(msg) {
  const box = document.getElementById('shareError');
  if (!box) return;
  box.textContent = msg || '';
  box.hidden = !msg;
}

function setShareResult(msg) {
  const box = document.getElementById('shareResult');
  if (!box) return;
  box.textContent = msg || '';
  box.hidden = !msg;
}

function setShareLink(url) {
  const row = document.getElementById('shareLinkRow');
  const input = document.getElementById('shareLink');
  if (input) input.value = url || '';
  if (row) row.hidden = !url;
}

function renderShareUsers(users) {
  const box = document.getElementById('shareUsers');
  if (!box) return;
  box.textContent = '';
  if (!users || users.length === 0) {
    const p = document.createElement('p');
    p.className = 'sheet-preview';
    p.textContent = 'Chưa chia sẻ cho tài khoản nào.';
    box.appendChild(p);
    return;
  }
  const title = document.createElement('p');
  title.className = 'field-label';
  title.textContent = 'Đã chia sẻ sổ này cho:';
  box.appendChild(title);
  users.forEach(u => {
    const row = document.createElement('div');
    row.className = 'share-user-row';
    const label = document.createElement('span');
    label.textContent = u.email + (u.name ? ' — ' + u.name : '');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'share-revoke-btn';
    btn.textContent = 'Thu hồi';
    btn.setAttribute('aria-label', 'Thu hồi quyền của ' + u.email);
    btn.onclick = function () { revokeShare(u.email); };
    row.appendChild(label);
    row.appendChild(btn);
    box.appendChild(row);
  });
}

async function loadShareInfo() {
  try {
    const res = await shareFetch('/api/share?sheetId=' +
      encodeURIComponent(window.CURRENT_SHEET_ID || ''), {}, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không đọc được thông tin chia sẻ.');
    const nameEl = document.getElementById('shareSheetName');
    if (nameEl) nameEl.textContent = data.sheetTitle ? '— ' + data.sheetTitle : '';
    const listEl = document.getElementById('shareSheetList');
    if (listEl) {
      listEl.textContent = (data.sheets || []).length
        ? 'Sẽ chia sẻ: ' + data.sheets.map(s => s.title + (s.readOnly ? ' (chỉ đọc)' : '')).join(' + ')
        : '';
    }
    setShareLink(data.url || '');
    renderShareUsers(data.users || []);
  } catch (err) {
    showShareError(err.message || 'Không đọc được thông tin chia sẻ.');
  }
}

function openShareModal() {
  showShareError('');
  setShareResult('');
  const email = document.getElementById('shareEmail');
  const name = document.getElementById('shareName');
  if (email) email.value = '';
  if (name) name.value = '';
  setShareLink('');
  renderShareUsers([]);
  shareFocusBefore = document.activeElement;
  const modal = document.getElementById('shareModal');
  if (modal) modal.classList.add('show');
  if (email && email.focus) {
    try { email.focus({ preventScroll: true }); } catch (e) { email.focus(); }
  }
  loadShareInfo();
}

function closeShareModal() {
  const modal = document.getElementById('shareModal');
  const wasOpen = !!(modal && modal.classList.contains('show'));
  if (modal) modal.classList.remove('show');
  if (!wasOpen) return;
  const back = shareFocusBefore;
  shareFocusBefore = null;
  if (back && back.focus && document.contains(back)) {
    try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

async function createShareLink() {
  const emailEl = document.getElementById('shareEmail');
  const nameEl = document.getElementById('shareName');
  const email = emailEl ? String(emailEl.value || '').trim() : '';
  const name = nameEl ? String(nameEl.value || '').trim() : '';
  if (!email) { showShareError('Nhập email Google của bạn muốn chia sẻ.'); return; }
  const btn = document.getElementById('shareCreateBtn');
  if (btn) { btn.disabled = true; btn.textContent = 'Đang tạo...'; }
  showShareError('');
  setShareResult('');
  try {
    const res = await shareFetch('/api/share', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheetId: window.CURRENT_SHEET_ID || '',
        email,
        name
      })
    }, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không chia sẻ được sổ này.');
    setShareLink(data.url || '');
    setShareResult('✅ ' + (data.message || 'Đã tạo link chia sẻ.'));
    if (typeof showToast === 'function') showToast('✅ ' + (data.message || 'Đã chia sẻ sổ'), 'ok');
    await loadShareInfo();
  } catch (err) {
    showShareError(err.message || 'Không chia sẻ được sổ này.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = 'Tạo link chia sẻ'; }
  }
}

async function copyShareLink() {
  const input = document.getElementById('shareLink');
  const url = input ? String(input.value || '') : '';
  if (!url) return;
  let ok = false;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      ok = true;
    }
  } catch (e) { /* thử cách cũ */ }
  if (!ok && input) {
    try {
      input.focus();
      input.select();
      ok = document.execCommand('copy');
    } catch (e) { /* ignore */ }
  }
  if (typeof showToast === 'function') {
    showToast(ok ? '✅ Đã copy link chia sẻ' : 'Chọn link rồi copy thủ công nhé', ok ? 'ok' : 'err');
  }
}

async function revokeShare(email) {
  if (!email) return;
  if (typeof confirm === 'function' && !confirm('Thu hồi quyền xem sổ này của ' + email + '?')) return;
  showShareError('');
  try {
    const res = await shareFetch('/api/unshare', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sheetId: window.CURRENT_SHEET_ID || '', email })
    }, 15000);
    if (typeof handleUnauthorized === 'function' && handleUnauthorized(res)) return;
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.success) throw new Error(data.error || 'Không thu hồi được chia sẻ.');
    if (typeof showToast === 'function') showToast('Đã thu hồi quyền của ' + email, 'ok');
    await loadShareInfo();
  } catch (err) {
    showShareError(err.message || 'Không thu hồi được chia sẻ.');
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('shareModal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeShareModal();
    if (e.key === 'Tab' && typeof trapModalFocus === 'function') {
      trapModalFocus(modal.querySelector('.sheet-modal'), e);
    }
  });
}
