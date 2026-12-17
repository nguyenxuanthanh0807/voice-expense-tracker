// =====================================================
// SW-REGISTER — đăng ký service worker + báo khi có bản mới
// Dùng chung cho /dashboard và /stats.
// =====================================================
(function () {
  'use strict';
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

  let reloading = false;
  let hadController = !!navigator.serviceWorker.controller;
  function reloadOnce() {
    if (reloading) return;
    reloading = true;
    location.reload();
  }

  function showUpdateBanner(reg) {
    if (document.getElementById('swUpdateBar')) return;
    const bar = document.createElement('div');
    bar.id = 'swUpdateBar';
    bar.setAttribute('role', 'status');
    bar.style.cssText =
      'position:fixed;left:50%;bottom:calc(76px + env(safe-area-inset-bottom));' +
      'transform:translateX(-50%);z-index:130;display:flex;align-items:center;gap:10px;' +
      'background:#1f2937;color:#fff;padding:10px 14px;border-radius:12px;font-size:13px;' +
      'box-shadow:0 10px 30px rgba(0,0,0,.28);max-width:92vw;';
    const text = document.createElement('span');
    text.textContent = 'Có bản mới của app.';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = 'Tải lại';
    btn.style.cssText =
      'background:#fbbf24;color:#1f2937;border:none;border-radius:8px;' +
      'padding:6px 12px;font-weight:700;font-size:13px;cursor:pointer;white-space:nowrap;';
    btn.addEventListener('click', () => {
      btn.disabled = true;
      if (reg.waiting) reg.waiting.postMessage({ type: 'SKIP_WAITING' });
      setTimeout(reloadOnce, 1500);
    });
    bar.appendChild(text);
    bar.appendChild(btn);
    document.body.appendChild(bar);
  }

  function trackRegistration(reg) {
    if (reg.waiting) showUpdateBanner(reg);
    reg.addEventListener('updatefound', () => {
      const nw = reg.installing;
      if (!nw) return;
      nw.addEventListener('statechange', () => {
        if (nw.state === 'installed' && navigator.serviceWorker.controller) {
          showUpdateBanner(reg);
        }
      });
    });
  }

  // Chỉ reload khi đã có SW cũ (cập nhật), không reload ở lần cài đầu tiên.
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) { hadController = true; return; }
    reloadOnce();
  });

  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').then(trackRegistration).catch(() => {});
  });
})();
