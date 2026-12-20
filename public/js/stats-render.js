// =====================================================
// STATS-RENDER — biểu đồ + các khối hiển thị (delta, tuần, gợi ý…)
// =====================================================
'use strict';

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
    const total = Number(data.total) || 0;
    const totalText = (typeof fmt !== 'undefined' && fmt.format) ? fmt.format(total) : String(total);
    canvas.setAttribute('aria-label',
      `Biểu đồ chi tiêu theo ngày trong tháng ${data.month || ''}: ${days.length} ngày, tổng ${totalText} đồng`);

    state.chart = new window.Chart(canvas, {
      type: 'bar',
      data: {
        labels: days.map(d => d.day),
        datasets: [{
          label: 'Chi (đ)',
          data: days.map(d => d.total),
          backgroundColor: '#4c5bd4',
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
    const monthNum = Number(String(data.month || '').slice(5));
    weeks.forEach((w) => {
      const from = w.from || (w.week - 1) * 7 + 1;
      const to = w.to || Math.min(w.week * 7, data.daysInMonth);
      const row = document.createElement('div');
      row.className = 'payer-row';

      const label = document.createElement('span');
      label.className = 'week-label';
      label.textContent = `Tuần ${w.week}`;
      const sub = document.createElement('span');
      sub.className = 'week-sub';
      const total = document.createElement('strong');

      if (!w.count) {
        // Bảng tuần chưa có khoản chi nào trong tháng
        row.classList.add('week-empty');
        sub.textContent = 'chưa có chi tiêu';
        total.textContent = money(0);
      } else {
        const range = w.label
          ? w.label
          : `${from === to ? from : `${from}–${to}`}/${monthNum}`;
        sub.textContent = `${range} · ${fmt.format(w.count)} lần`;
        total.textContent = money(w.total);
      }
      label.appendChild(sub);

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
      ico.setAttribute('aria-hidden', 'true');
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

  function renderProfit(p, data) {
    const income = el('profitIncome');
    const expense = el('profitExpense');
    const net = el('profitNet');
    const note = el('profitNote');
    const title = el('profitTitle');
    if (!income || !expense || !net || !note) return;

    if (title) title.textContent = 'Thu – Chi – Lời/Lỗ' + (data && data.monthLabel ? ' — ' + data.monthLabel : '');
    net.className = 'profit-net';
    note.textContent = '';

    if (!p) {
      income.textContent = '—';
      expense.textContent = '—';
      net.textContent = '—';
      note.textContent = 'Chỉ tính cho tháng của tab';
      return;
    }

    expense.textContent = money(p.expense);
    if (!p.hasIncome) {
      income.textContent = '—';
      net.textContent = '—';
      note.textContent = 'Chưa có bảng thu nhập trong tab';
      return;
    }

    income.textContent = money(p.income);
    const sign = p.profit > 0 ? '+' : (p.profit < 0 ? '−' : '');
    net.textContent = sign + money(Math.abs(p.profit));
    if (p.profit > 0) {
      net.classList.add('profit');
      note.textContent = 'Tháng này LỜI';
    } else if (p.profit < 0) {
      net.classList.add('loss');
      note.textContent = 'Tháng này LỖ';
    } else {
      net.classList.add('even');
      note.textContent = 'Hoà vốn';
    }
  }
