// =====================================================
// STATS (client) — trang thống kê tháng
// Chỉ gọi API đọc (/api/sheets, /api/tables, /api/stats).
// =====================================================
(function () {
  'use strict';

  const fmt = new Intl.NumberFormat('vi-VN');
  const money = (n) => fmt.format(Math.round(Number(n) || 0)) + ' đ';
  const el = (id) => document.getElementById(id);

  const state = { sheets: [], tables: [], chart: null, loadId: 0, aiId: 0 };

  function setStatus(msg, isError) {
    const box = el('statusText');
    box.textContent = msg || '';
    box.classList.toggle('error', !!isError);
  }

  async function getJson(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    let body = null;
    try { body = await res.json(); } catch (e) { /* không phải JSON */ }
    if (!res.ok) throw new Error((body && body.error) || ('HTTP ' + res.status));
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

  async function loadSheets() {
    const data = await getJson('/api/sheets');
    // Chỉ tab dữ liệu (bỏ tab hệ thống / tổng hợp / biểu mẫu)
    state.sheets = (data.sheets || []).filter(s => !s.readOnly);
    fillSelect(el('sheetSelect'), state.sheets.map(s => ({ value: s.sheetId, title: s.title })),
      s => s.title);
    if (data.defaultSheetId != null && state.sheets.some(s => s.sheetId === data.defaultSheetId)) {
      el('sheetSelect').value = String(data.defaultSheetId);
    }
  }

  async function loadTables() {
    const gid = el('sheetSelect').value;
    if (!gid) return;
    const data = await getJson('/api/tables?sheetId=' + encodeURIComponent(gid));
    const all = data.tables || [];
    // Ưu tiên bảng chi phí; không có thì mới hiện tất cả
    const expenses = all.filter(t => t.kind === 'expense');
    state.tables = expenses.length > 0 ? expenses : all;
    fillSelect(el('tableSelect'), state.tables.map(t => ({ value: t.key, label: t.label })),
      t => t.label);
    el('tableSelect').disabled = state.tables.length === 0;
  }

  function clearSummary() {
    ['statTotal', 'statCount', 'statAverage', 'statMax'].forEach(id => { el(id).textContent = '—'; });
    const delta = el('statDelta');
    delta.textContent = '';
    delta.className = 'delta';
    el('topNotes').innerHTML = '';
    el('notesEmpty').hidden = false;
    el('weekRows').innerHTML = '';
    el('weekEmpty').hidden = false;
    el('insightList').innerHTML = '';
    el('insightEmpty').hidden = false;
    el('budgetCard').hidden = true;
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

    el('chartTitle').textContent = 'Chi theo ngày — ' + data.monthLabel;
    drawChart(data);
    renderDelta(data);
    renderBudget(data.budget);
    renderWeeks(data);
    renderInsights(data.insights);
    renderNotes(data.topNotes);
    renderPayer(data.byPayer);

    if (data.aiEnabled) loadAiAdvice(data);
    else hideAi();

    setStatus((data.label || '') + ' · ' + data.monthLabel, false);
  }

  // Bề rộng tối thiểu mỗi ngày trên trục X: đủ chỗ cho nhãn "31" mà không chồng nhau.
  // Tháng dài hơn bề rộng màn hình thì người dùng vuốt ngang (xem .chart-scroll).
  const DAY_SLOT_PX = 18;

  /**
   * Các ngày cần vẽ:
   * - Tháng đang chạy: chỉ tới hôm nay (ngày tương lai luôn trống) để cột không bị dồn.
   * - Tháng đã qua: cả tháng.
   * - Luôn giữ tới ngày xa nhất có dữ liệu (phòng khi Sheet có ngày tương lai).
   */
  function visibleDays(data) {
    const all = Array.isArray(data.byDay) ? data.byDay : [];
    let lastDataDay = 0;
    all.forEach(d => { if (d.count > 0) lastDataDay = Math.max(lastDataDay, d.day); });
    let maxDay = all.length;
    if (data.isCurrentMonth && data.todayDay > 0) {
      maxDay = Math.min(all.length, Math.max(data.todayDay, lastDataDay, 1));
    }
    return all.slice(0, maxDay);
  }

  function drawChart(data) {
    const canvas = el('dailyChart');
    const empty = el('chartEmpty');
    const wrap = canvas.parentElement;

    if (state.chart) { state.chart.destroy(); state.chart = null; }

    if (!data.total) {
      canvas.style.display = 'none';
      if (wrap) wrap.style.width = '';
      empty.hidden = false;
      empty.textContent = 'Chưa có khoản chi nào trong tháng này.';
      return;
    }
    if (typeof window.Chart !== 'function') {
      canvas.style.display = 'none';
      if (wrap) wrap.style.width = '';
      empty.hidden = false;
      empty.textContent = 'Không tải được thư viện biểu đồ.';
      return;
    }

    canvas.style.display = 'block';
    empty.hidden = true;

    const days = visibleDays(data);
    if (wrap) wrap.style.width = (days.length * DAY_SLOT_PX) + 'px';

    state.chart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: days.map(d => d.day),
        datasets: [{
          label: 'Chi (đ)',
          data: days.map(d => d.total),
          backgroundColor: '#667eea',
          borderRadius: 4,
          maxBarThickness: 18
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
          legend: { display: false },
          tooltip: {
            callbacks: {
              title: (items) => 'Ngày ' + items[0].label,
              label: (ctx) => money(ctx.raw)
            }
          }
        },
        scales: {
          x: {
            grid: { display: false },
            ticks: {
              autoSkip: false,
              maxRotation: 0,
              font: { size: days.length <= 16 ? 11 : 10 }
            }
          },
          y: {
            beginAtZero: true,
            ticks: { callback: (v) => fmt.format(v) }
          }
        }
      }
    });
  }

  function renderBudget(b) {
    const card = el('budgetCard');
    if (!b) { card.hidden = true; return; }
    card.hidden = false;

    el('budgetSpent').textContent = money(b.spent);
    el('budgetTotal').textContent = '/ ' + money(b.amount);

    const fill = el('budgetFill');
    fill.style.width = Math.min(100, Math.max(0, b.percent)) + '%';
    fill.className = b.status === 'over' ? 'over' : b.status === 'warn' ? 'warn' : '';

    const parts = [`Đã dùng ${b.percent}%`];
    if (b.remaining >= 0) parts.push(`còn ${money(b.remaining)}`);
    else parts.push(`vượt ${money(Math.abs(b.remaining))}`);

    if (b.remaining >= 0 && b.isCurrent && b.daysLeft > 0) {
      parts.push(`${b.daysLeft} ngày còn lại (~${money(Math.round(b.remaining / b.daysLeft))}/ngày)`);
    }
    if (b.isCurrent) parts.push(`dự kiến ${money(b.projected)}`);

    el('budgetNote').textContent = parts.join(' · ');
  }

  function renderDelta(data) {
    const box = el('statDelta');
    box.textContent = '';
    box.className = 'delta';
    const prev = data.previous;
    if (!prev) return;

    if (!prev.total) {
      if (data.total) box.textContent = 'Tháng trước chưa có khoản chi';
      return;
    }

    const pct = Math.round(((data.total - prev.total) / prev.total) * 100);
    const sign = pct > 0 ? '+' : '';
    box.textContent = `${sign}${pct}% so với ${prev.monthLabel}`;
    if (pct > 0) box.className = 'delta up';
    else if (pct < 0) box.className = 'delta down';
  }

  function renderWeeks(data) {
    const box = el('weekRows');
    box.innerHTML = '';
    const weeks = data.byWeek || [];
    el('weekEmpty').hidden = weeks.length > 0;
    weeks.forEach((w) => {
      const from = (w.week - 1) * 7 + 1;
      const to = Math.min(w.week * 7, data.daysInMonth);
      const row = document.createElement('div');
      row.className = 'payer-row';

      const label = document.createElement('span');
      label.className = 'week-label';
      label.textContent = `Tuần ${w.week}`;
      const sub = document.createElement('span');
      sub.className = 'week-sub';
      sub.textContent = `${from}–${to}/${Number(data.month.slice(5))} · ${fmt.format(w.count)} lần`;
      label.appendChild(sub);

      const total = document.createElement('strong');
      total.textContent = money(w.total);

      row.appendChild(label);
      row.appendChild(total);
      box.appendChild(row);
    });
  }

  function renderInsights(list) {
    const ul = el('insightList');
    ul.innerHTML = '';
    if (!list || list.length === 0) {
      el('insightEmpty').hidden = false;
      return;
    }
    el('insightEmpty').hidden = true;
    list.forEach((item) => {
      const li = document.createElement('li');
      li.className = item.level || 'info';

      const ico = document.createElement('span');
      ico.className = 'ico';
      ico.textContent = item.icon || '•';

      const body = document.createElement('div');
      body.className = 'body';
      const title = document.createElement('div');
      title.className = 'ttl';
      title.textContent = item.title || '';
      const text = document.createElement('div');
      text.className = 'txt';
      text.textContent = item.text || '';
      body.appendChild(title);
      body.appendChild(text);

      li.appendChild(ico);
      li.appendChild(body);
      ul.appendChild(li);
    });
  }

  function hideAi() {
    state.aiId++;
    const box = el('aiBox');
    if (box) box.hidden = true;
    const text = el('aiText');
    if (text) text.textContent = '';
  }

  async function loadAiAdvice(data) {
    const box = el('aiBox');
    const text = el('aiText');
    if (!box || !text) return;

    const id = ++state.aiId;
    box.hidden = false;
    text.textContent = 'Đang tạo nhận xét…';

    const params = new URLSearchParams({ sheetId: el('sheetSelect').value });
    if (data.tableKey) params.set('tableKey', data.tableKey);
    if (data.month) params.set('month', data.month);

    try {
      const res = await getJson('/api/advice?' + params.toString());
      if (id !== state.aiId) return;
      const ai = res.ai || {};
      text.textContent = ai.text || ai.error || 'Chưa có nhận xét AI.';
    } catch (err) {
      if (id !== state.aiId) return;
      text.textContent = 'Không tải được nhận xét AI.';
    }
  }

  function renderNotes(list) {
    const ul = el('topNotes');
    ul.innerHTML = '';
    if (!list || list.length === 0) {
      el('notesEmpty').hidden = false;
      return;
    }
    el('notesEmpty').hidden = true;
    list.forEach((n) => {
      const li = document.createElement('li');

      const name = document.createElement('span');
      name.className = 'note-name';
      name.textContent = n.note;

      const count = document.createElement('span');
      count.className = 'note-count';
      count.textContent = fmt.format(n.count) + ' lần';

      const total = document.createElement('span');
      total.className = 'note-money';
      total.textContent = money(n.total);

      li.appendChild(name);
      li.appendChild(count);
      li.appendChild(total);
      ul.appendChild(li);
    });
  }

  function renderPayer(payer) {
    const card = el('payerCard');
    if (!payer) { card.hidden = true; return; }
    card.hidden = false;
    el('payerAnh').textContent = money(payer.anh);
    el('payerEm').textContent = money(payer.em);
  }

  async function init() {
    try {
      await loadSheets();
      await loadTables();
      await loadStats();
    } catch (err) {
      setStatus(err.message || 'Không tải được dữ liệu.', true);
    }

    el('sheetSelect').addEventListener('change', async () => {
      try {
        await loadTables();
        await loadStats();
      } catch (err) {
        setStatus(err.message || 'Không tải được dữ liệu.', true);
      }
    });
    el('tableSelect').addEventListener('change', loadStats);
    el('monthInput').addEventListener('change', loadStats);
  }

  init();
})();
