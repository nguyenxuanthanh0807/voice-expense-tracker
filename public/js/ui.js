// =====================================================
// UI — tiện ích dùng chung: toast, 401, điều hướng tab/bảng
// =====================================================

/** Phiên đăng nhập hết hạn → quay về trang đăng nhập */
function handleUnauthorized(res) {
  if (res.status !== 401) return false;
  showToast('Phiên đăng nhập đã hết hạn — đang quay về trang đăng nhập…', 'err');
  setTimeout(() => { location.href = '/'; }, 1200);
  return true;
}

function showToast(msg, kind) {
  const el = document.getElementById('toast');
  const isErr = kind !== 'ok';
  el.textContent = msg;
  el.className = 'toast ' + (isErr ? 'err' : 'ok');
  el.setAttribute('role', isErr ? 'alert' : 'status');
  el.setAttribute('aria-live', isErr ? 'assertive' : 'polite');
  el.style.display = 'block';
  el.style.animation = 'slideIn .3s ease';
  clearTimeout(el._t);
  el._t = setTimeout(() => { el.style.display = 'none'; }, 4000);
}

/** Giữ focus trong modal khi bấm Tab (gọi từ handler keydown của modal) */
function trapModalFocus(container, event) {
  if (!container || event.key !== 'Tab') return;
  const nodes = container.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  const list = Array.from(nodes).filter(el => !el.disabled && el.offsetParent !== null);
  if (!list.length) return;
  const first = list[0];
  const last = list[list.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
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
