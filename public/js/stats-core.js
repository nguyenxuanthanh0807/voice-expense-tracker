// =====================================================
// STATS-CORE — trạng thái, gọi API đọc, tải tab/bảng, render tổng
// =====================================================
'use strict';

  const MoneyFmt = (typeof window !== 'undefined' && window.MoneyFormat)
    || { formatNumber: (n) => new Intl.NumberFormat('vi-VN').format(Number(n) || 0) };
  const fmt = { format: (n) => MoneyFmt.formatNumber(n) };
  const money = (n) => MoneyFmt.formatNumber(Math.round(Number(n) || 0)) + ' đ';
  const el = (id) => document.getElementById(id);

  const state = {
    sheets: [], tables: [], chart: null, loadId: 0, aiId: 0,
    goals: [], goalMonth: '', goalDays: 0, canEditGoals: true,
    latestMonth: ''
  };

  const GOAL_TYPE_HINTS = {
    tiet_kiem: 'Dựa trên: tổng thu nhập của bảng thu nhập. Ví dụ: mục tiêu 3 triệu, đã thu 2 triệu → còn thiếu 1 triệu.',
    chi_tieu: 'Dựa trên: Tổng chi tiêu. Ví dụ: đặt 2 triệu, đã chi 1,5 triệu → còn 500k.',
    thu_nhap: 'Dựa trên: tổng thu nhập của bảng thu nhập. Ví dụ: đặt 10 triệu, đã có 8,5 triệu → còn thiếu 1,5 triệu.',
    nhom: 'Dựa trên: các khoản chi có Nội dung khớp nhóm. Ví dụ: Ăn uống tối đa 1 triệu.'
  };

  function setStatus(msg, isError) {
    const box = el('statusText');
    box.textContent = msg || '';
    box.classList.toggle('error', !!isError);
  }

  /** Lỗi hiện NGAY DƯỚI form mục tiêu (card phía trên dễ bị bỏ sót trên điện thoại) */
  function setGoalError(msg) {
    const box = el('goalFormError');
    if (!box) { setStatus(msg, true); return; }
    box.textContent = msg || '';
    box.hidden = !msg;
    if (!msg) return;
    const form = el('goalForm');
    if (form && form.scrollIntoView) form.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearGoalError() {
    const box = el('goalFormError');
    if (!box) return;
    box.textContent = '';
    box.hidden = true;
  }

  function statsFetch(url, opts, ms) {
    if (typeof window !== 'undefined' && window.NetFetch && window.NetFetch.fetchWithTimeout) {
      return window.NetFetch.fetchWithTimeout(url, opts, ms);
    }
    return fetch(url, opts);
  }

  async function getJson(url) {
    const res = await statsFetch(url, { headers: { Accept: 'application/json' } }, 25000);
    let body = null;
    try { body = await res.json(); } catch (e) { /* không phải JSON */ }
    if (!res.ok) throw new Error((body && body.error) || ('HTTP ' + res.status));
    return body;
  }

  async function postJson(url, payload) {
    const res = await statsFetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }, 20000);
    let body = null;
    try { body = await res.json(); } catch (e) { /* không phải JSON */ }
    if (res.status === 401) {
      location.href = '/';
      throw new Error('Phiên đăng nhập đã hết hạn.');
    }
    if (!res.ok) {
      const base = (body && body.error) || ('HTTP ' + res.status);
      const detail = body && body.detail ? ' — ' + body.detail : '';
      throw new Error(base + detail);
    }
    return body;
  }

  function fillSelect(select, items, labelOf) {
    select.innerHTML = '';
    items.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = String(item.value);
      opt.textContent = labelOf(item);
      select.appendChild(opt);
    });
  }

  /** "YYYY-MM" của tab đang chọn (null nếu tab không phải tab tháng) */
  function selectedSheetMonth() {
    const gid = el('sheetSelect').value;
    const s = state.sheets.find(x => String(x.sheetId) === String(gid));
    return s && s.month ? s.month : '';
  }

  /**
   * Đổi tab tháng → đổi ô Tháng theo tab.
   * Tab du lịch (không có tháng trong tên) → lấy tháng có khoản chi mới nhất
   * (`latestMonth` từ /api/tables) để không kẹt ở tháng của tab mặc định.
   */
  function syncMonthToSheet(force) {
    const month = selectedSheetMonth() || state.latestMonth || '';
    if (!month) return;
    const input = el('monthInput');
    if (force || !input.value) input.value = month;
  }

  async function loadSheets() {
    const data = await getJson('/api/sheets');
    // Chỉ tab dữ liệu (bỏ tab hệ thống / tổng hợp / biểu mẫu)
    state.sheets = (data.sheets || []).filter(s => !s.readOnly);
    fillSelect(el('sheetSelect'), state.sheets.map(s => ({ value: s.sheetId, title: s.title })),
      s => s.title);
    if (data.defaultSheetId != null && state.sheets.some(s => s.sheetId === data.defaultSheetId)) {
      el('sheetSelect').value = String(data.defaultSheetId);
    }
    syncMonthToSheet(true);
  }

  async function loadTables() {
    const gid = el('sheetSelect').value;
    if (!gid) return;
    const data = await getJson('/api/tables?sheetId=' + encodeURIComponent(gid));
    state.latestMonth = data.latestMonth || '';
    const all = data.tables || [];
    // Ưu tiên bảng chi phí; thêm lựa chọn tổng tháng trên các bảng tuần
    const expenses = all.filter(t => t.kind === 'expense');
    const weekly = expenses.filter(t => (window.WeekLabels ? window.WeekLabels.WEEK_TABLE_RE : /tổng chi tuần/i).test(t.label || ''));
    const withAll = weekly.length > 0
      ? [{ key: '__all__', label: 'Tất cả tuần (tổng tháng)' }, ...expenses]
      : expenses;
    state.tables = withAll.length > 0 ? withAll : all;
    fillSelect(el('tableSelect'), state.tables.map(t => ({ value: t.key, label: t.label })),
      t => t.label);
    el('tableSelect').disabled = state.tables.length === 0;
  }

  function clearSummary() {
    state.goals = [];
    state.goalMonth = '';
    state.goalDays = 0;
    ['statTotal', 'statCount', 'statAverage', 'statMax'].forEach(id => { el(id).textContent = '—'; });
    const delta = el('statDelta');
    delta.textContent = '';
    delta.className = 'delta';
    renderProfit(null);
    el('topNotes').innerHTML = '';
    el('notesEmpty').hidden = false;
    el('weekRows').innerHTML = '';
    el('weekEmpty').hidden = false;
    el('insightList').innerHTML = '';
    el('insightEmpty').hidden = false;
    el('goalList').innerHTML = '';
    el('goalEmpty').hidden = false;
    closeGoalForm();
    hideAi();
    el('payerCard').hidden = true;
    el('chartEmpty').hidden = false;
    el('chartEmpty').textContent = 'Chưa có khoản chi nào trong tháng này.';
    el('dailyChart').style.display = 'none';
    const wrap = el('dailyChart').parentElement;
    if (wrap) wrap.style.width = '';
    if (state.chart) { state.chart.destroy(); state.chart = null; }
  }

  async function loadStats() {
    const gid = el('sheetSelect').value;
    const tableKey = el('tableSelect').value;
    const month = el('monthInput').value;
    if (!gid) return;
    closeGoalForm();

    if (state.tables.length === 0) {
      clearSummary();
      setStatus('Tab này không có bảng chi tiêu để thống kê.', true);
      return;
    }

    const params = new URLSearchParams({ sheetId: gid });
    if (tableKey) params.set('tableKey', tableKey);
    if (month) params.set('month', month);

    const id = ++state.loadId;
    setStatus('Đang tải…', false);
    try {
      const data = await getJson('/api/stats?' + params.toString());
      if (id !== state.loadId) return;          // bỏ kết quả của request cũ
      render(data);
    } catch (err) {
      if (id !== state.loadId) return;
      clearSummary();
      setStatus(err.message || 'Không tải được thống kê.', true);
    }
  }

  function render(data) {
    el('statTotal').textContent = money(data.total);
    el('statCount').textContent = fmt.format(data.count || 0) + ' khoản';
    el('statAverage').textContent = money(data.average);
    el('statMax').textContent = money(data.max);

    state.goals = data.goals || [];
    state.goalMonth = data.month || '';
    state.goalDays = data.daysInMonth || 0;
    state.canEditGoals = data.canEditGoals !== false;

    el('chartTitle').textContent = 'Chi theo ngày — ' + data.monthLabel;
    drawChart(data);
    renderDelta(data);
    renderProfit(data.profit, data);
    renderGoals(state.goals);
    renderWeeks(data);
    renderInsights(data.insights);
    renderNotes(data.topNotes);
    renderPayer(data.byPayer);

    if (data.aiEnabled) loadAiAdvice(data);
    else hideAi();

    setStatus((data.label || '') + ' · ' + data.monthLabel, false);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { state, selectedSheetMonth, syncMonthToSheet };
  }
