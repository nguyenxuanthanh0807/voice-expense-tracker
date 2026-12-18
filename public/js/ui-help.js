// =====================================================
// UI-HELP — mở/đóng modal hướng dẫn nhanh
// =====================================================
function openHelp() {
  const modal = document.getElementById('helpModal');
  if (modal) modal.classList.add('show');
}
function closeHelp() {
  const modal = document.getElementById('helpModal');
  if (modal) modal.classList.remove('show');
}
if (typeof document !== 'undefined') {
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const modal = document.getElementById('helpModal');
    if (modal && modal.classList.contains('show')) closeHelp();
  });
}
