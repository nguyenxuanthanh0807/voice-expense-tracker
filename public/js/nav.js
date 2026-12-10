// =====================================================
// NAV — menu ☰ cho điện thoại (dùng chung dashboard + stats)
// =====================================================
(function () {
  'use strict';

  function menu() { return document.getElementById('navMenu'); }
  function btn() { return document.getElementById('menuBtn'); }

  function closeMenu() {
    const m = menu();
    const b = btn();
    if (m) m.classList.remove('open');
    if (b) b.setAttribute('aria-expanded', 'false');
  }

  window.toggleNavMenu = function (event) {
    if (event) event.stopPropagation();
    const m = menu();
    const b = btn();
    if (!m) return;
    const open = m.classList.toggle('open');
    if (b) b.setAttribute('aria-expanded', open ? 'true' : 'false');
  };

  document.addEventListener('click', function (event) {
    const m = menu();
    if (!m || !m.classList.contains('open')) return;
    const b = btn();
    if (m.contains(event.target) || (b && b.contains(event.target))) return;
    closeMenu();
  });

  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') closeMenu();
  });
})();
