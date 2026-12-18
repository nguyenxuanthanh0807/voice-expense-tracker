// =====================================================
// UI-HISTORY-FILTER — tìm kiếm / lọc bảng lịch sử
// =====================================================

/** Bỏ dấu tiếng Việt + lower để tìm kiếm lịch sử dễ hơn */
function historyFold(s) {
  return String(s == null ? '' : s)
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/Đ/g, 'D')
    .toLowerCase();
}

/** Dòng lịch sử có khớp từ khoá tìm kiếm không */
function historyTextMatches(text, query) {
  const q = historyFold(query).trim();
  if (!q) return true;
  return historyFold(text).includes(q);
}

/** 1 dòng lịch sử có khớp bộ lọc không (data = {text, payer, date}) */
function historyRowMatches(data, query, payerFilter, dateFilter) {
  const d = data || {};
  if (payerFilter && String(d.payer || '') !== String(payerFilter)) return false;
  if (dateFilter) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateFilter));
    if (m) {
      const ddmm = `${Number(m[3])}/${Number(m[2])}/${m[1]}`;
      const raw = String(d.date || '');
      if (!raw) return false;
      const parts = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
      if (!parts) return false;
      if (`${Number(parts[1])}/${Number(parts[2])}/${parts[3]}` !== ddmm) return false;
    }
  }
  return historyTextMatches(d.text || '', query);
}

/** Lọc các dòng trong bảng lịch sử theo tìm kiếm / người trả / ngày */
function filterHistory() {
  if (typeof document === 'undefined') return;
  const input = document.getElementById('historySearch');
  const payerSel = document.getElementById('historyFilterPayer');
  const dateInput = document.getElementById('historyFilterDate');
  const tbody = document.querySelector('.history-table tbody');
  if (!tbody) return;
  const q = input ? input.value : '';
  const payer = payerSel ? payerSel.value : '';
  const date = dateInput ? dateInput.value : '';
  Array.from(tbody.children || []).forEach(tr => {
    const ok = historyRowMatches({
      text: tr.textContent || '',
      payer: tr.dataset ? tr.dataset.payer : '',
      date: tr.dataset ? tr.dataset.date : ''
    }, q, payer, date);
    tr.style.display = ok ? '' : 'none';
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { historyFold, historyTextMatches, historyRowMatches };
}
