// =====================================================
// UI-HELP — mở/đóng modal hướng dẫn nhanh
// =====================================================
let helpFocusBefore = null;

function openHelp() {
  const modal = document.getElementById('helpModal');
  if (!modal) return;
  helpFocusBefore = document.activeElement;
  modal.classList.add('show');
  const btn = modal.querySelector('.sheet-create');
  if (btn && btn.focus) {
    try { btn.focus({ preventScroll: true }); } catch (e) { btn.focus(); }
  }
}

function closeHelp() {
  const modal = document.getElementById('helpModal');
  const wasOpen = !!(modal && modal.classList.contains('show'));
  if (modal) modal.classList.remove('show');
  if (!wasOpen) return;
  const back = helpFocusBefore;
  helpFocusBefore = null;
  if (back && back.focus && document.contains(back)) {
    try { back.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    const modal = document.getElementById('helpModal');
    if (!modal || !modal.classList.contains('show')) return;
    if (e.key === 'Escape') closeHelp();
    if (e.key === 'Tab' && typeof trapModalFocus === 'function') {
      trapModalFocus(modal.querySelector('.sheet-modal'), e);
    }
  });
}
