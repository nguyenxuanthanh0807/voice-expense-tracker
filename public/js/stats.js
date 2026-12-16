// =====================================================
// STATS (client) — trang thống kê tháng
// Chỉ gọi API đọc (/api/sheets, /api/tables, /api/stats).
// =====================================================
(function () {
  'use strict';

  const fmt = new Intl.NumberFormat('vi-VN');
  const money = (n) => fmt.format(Math.round(Number(n) || 0)) + ' đ';
  const el = (id) => document.getElementById(id);

  const state = {
    sheets: [], tables: [], chart: null, loadId: 0, aiId: 0,
    goals: [], goalMonth: '', goalDays: 0, canEditGoals: true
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

  async function getJson(url) {
    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    let body = null;
    try { body = await res.json(); } catch (e) { /* không phải JSON */ }
    if (!res.ok) throw new Error((body && body.error) || ('HTTP ' + res.status));
    return body;
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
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

  /** Đổi tab tháng → đổi ô Tháng theo tab; tab không có tháng thì giữ nguyên */
  function syncMonthToSheet(force) {
    const month = selectedSheetMonth();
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
    const all = data.tables || [];
    // Ưu tiên bảng chi phí; thêm lựa chọn tổng tháng trên các bảng tuần
    const expenses = all.filter(t => t.kind === 'expense');
    const weekly = expenses.filter(t => /tổng chi tuần/i.test(t.label || ''));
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

  function renderGoals(list) {
    const box = el('goalList');
    box.innerHTML = '';
    el('goalEmpty').hidden = !!(list && list.length);
    el('goalAddBtn').hidden = !state.canEditGoals;
    el('goalCopyBtn').hidden = !state.canEditGoals;
    if (!list || list.length === 0) return;

    // Nếu nhiều mục tiêu trùng tên, đánh số để phân biệt
    const totals = {};
    list.forEach(g => {
      const base = g.title || 'Mục tiêu';
      totals[base] = (totals[base] || 0) + 1;
    });
    const seen = {};

    list.forEach((g) => {
      const item = document.createElement('div');
      item.className = 'goal-item' + (g.status === 'over' ? ' over' : '');

      const top = document.createElement('div');
      top.className = 'goal-top';

      const info = document.createElement('div');
      const title = document.createElement('div');
      title.className = 'goal-title';
      const base = g.title || 'Mục tiêu';
      let displayTitle = base;
      if (totals[base] > 1) {
        seen[base] = (seen[base] || 0) + 1;
        displayTitle = `${base} #${seen[base]}`;
      }
      title.textContent = displayTitle;
      const sub = document.createElement('div');
      sub.className = 'goal-sub';
      sub.textContent = [g.typeLabel, `${g.fromText} – ${g.toText}`]
        .filter(Boolean).join(' · ');
      info.appendChild(title);
      info.appendChild(sub);
      if (g.crossMonth) {
        const warn = document.createElement('div');
        warn.className = 'goal-sub goal-warn';
        warn.textContent = '⚠️ Kỳ vượt tháng — chỉ tính dữ liệu trong tab này';
        info.appendChild(warn);
      }

      top.appendChild(info);
      if (state.canEditGoals) {
        const actions = document.createElement('div');
        actions.className = 'goal-actions';
        const edit = document.createElement('button');
        edit.type = 'button';
        edit.textContent = 'Sửa';
        edit.onclick = () => openGoalForm(g.id);
        const del = document.createElement('button');
        del.type = 'button';
        del.textContent = 'Xoá';
        del.onclick = () => deleteGoal(g.id);
        actions.appendChild(edit);
        actions.appendChild(del);
        top.appendChild(actions);
      }

      const bar = document.createElement('div');
      bar.className = 'goal-bar';
      const fill = document.createElement('div');
      fill.style.width = Math.min(100, Math.max(0, Number(g.percent) || 0)) + '%';
      fill.className = barClass(g);
      bar.appendChild(fill);

      const meta = document.createElement('div');
      meta.className = 'goal-meta';
      meta.textContent = goalMeta(g);

      item.appendChild(top);
      item.appendChild(bar);
      item.appendChild(meta);
      box.appendChild(item);
    });

    queueGoalPopups(list);
  }

  /** Mục tiêu đã đạt chưa (tối thiểu: đạt ≥ đích; tối đa: chưa vượt đích) */
  function goalAchieved(g) {
    const target = Number(g.target) || 0;
    const actual = Number(g.actual) || 0;
    if (!target) return false;
    return g.mode === 'max' ? actual <= target : actual >= target;
  }

  /** Màu thanh: xanh = đạt/trong mức, cam = 80–99%, đỏ = chưa đạt/vượt */
  function barClass(g) {
    const pct = Number(g.percent) || 0;
    const actual = Number(g.actual) || 0;
    const target = Number(g.target) || 0;
    if (g.mode === 'max') {
      if (actual > target) return 'over';
      return pct >= 80 ? 'warn' : 'done';
    }
    if (actual >= target) return 'done';
    return pct >= 80 ? 'warn' : 'over';
  }

  function goalStateText(g) {
    if (g.mode === 'max') return goalAchieved(g) ? 'Trong mức' : 'Vượt mức';
    return goalAchieved(g) ? 'Đã đạt' : 'Chưa đạt';
  }

  /** daysLeft → "còn 3 tuần nữa" / "còn 5 ngày nữa" / "" (đã hết kỳ) */
  function timeLeftText(daysLeft) {
    if (daysLeft == null) return '';
    const n = Number(daysLeft);
    if (!Number.isFinite(n) || n < 0) return '';
    if (n === 0) return 'hết hạn hôm nay';
    if (n % 7 === 0) return `còn ${n / 7} tuần nữa`;
    return `còn ${n} ngày nữa`;
  }

  function goalMeta(g) {
    const pct = Number(g.percent) || 0;
    const target = money(g.target);
    const actual = money(g.actual);
    const isIncome = g.type === 'tiet_kiem' || g.type === 'thu_nhap';

    // Dòng 1: đã có / đã chi so với mục tiêu + trạng thái
    const head = (isIncome
      ? `Đã có ${actual} / ${target} (${pct}%)`
      : `Đã chi ${actual} / ${target} (${pct}%)`) + ` · ${goalStateText(g)}`;

    // Dòng 2: còn thiếu / còn lại + thời gian còn lại
    let tail;
    let showTime = true;
    if (isIncome) {
      if (g.remaining > 0) {
        tail = `Còn thiếu ${money(g.remaining)}`;
      } else {
        tail = 'Đã đạt mục tiêu';
        showTime = false;
      }
    } else if (g.remaining >= 0) {
      tail = `Còn ${money(g.remaining)}`;
    } else {
      tail = `Vượt ${money(Math.abs(g.remaining))}`;
      showTime = false;
    }

    const time = showTime ? timeLeftText(g.daysLeft) : '';
    const until = g.toText ? `đến ${g.toText}` : '';
    const when = time ? ` · ${time}${until ? ' (' + until + ')' : ''}` : '';

    let text = `${head}\n${tail}${when}`;

    if (g.hasIncome === false && isIncome) {
      text += ' · chưa có dữ liệu thu nhập';
    }
    return text;
  }

  function toISO(p) {
    if (!p) return '';
    const pad = n => String(n).padStart(2, '0');
    return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
  }

  function isoToVN(s) {
    const m = String(s || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return '';
    return `${Number(m[3])}/${Number(m[2])}/${m[1]}`;
  }

  function monthStartISO() {
    return state.goalMonth ? state.goalMonth + '-01' : '';
  }

  function monthEndISO() {
    if (!state.goalMonth || !state.goalDays) return '';
    return `${state.goalMonth}-${String(state.goalDays).padStart(2, '0')}`;
  }

  function goalMonthLabel() {
    const m = /^(\d{4})-(\d{2})$/.exec(state.goalMonth || '');
    return m ? `${m[2]}/${m[1]}` : (state.goalMonth || '');
  }

  /** Nhãn dưới form: "Áp dụng cho tháng 12/2026" hoặc "Kỳ: 1/12/2026 – 31/1/2027 (vượt tháng)" */
  function updateGoalMonthHint() {
    const box = el('goalMonthHint');
    if (!box) return;
    const range = el('goalPeriod').value === 'range';
    const fromIso = el('goalFrom').value;
    const toIso = el('goalTo').value;
    if (range && fromIso && toIso && fromIso.slice(0, 7) !== toIso.slice(0, 7)) {
      box.textContent = `Kỳ: ${isoToVN(fromIso)} – ${isoToVN(toIso)} (vượt tháng)`;
      return;
    }
    box.textContent = 'Áp dụng cho tháng ' + goalMonthLabel();
  }

  // ---------- Khoá cuộn nền: iOS/Safari cần position: fixed ----------
  let lockedScrollY = 0;

  function lockBodyScroll() {
    if (document.body.classList.contains('modal-open')) return;
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.classList.add('modal-open');
  }

  function unlockBodyScroll() {
    const stillOpen = (el('goalModal') && el('goalModal').classList.contains('show')) ||
      (el('goalConfirm') && el('goalConfirm').classList.contains('show')) ||
      (el('goalCelebrate') && el('goalCelebrate').classList.contains('show'));
    if (stillOpen) return;
    document.body.classList.remove('modal-open');
    document.body.style.top = '';
    if (lockedScrollY) window.scrollTo(0, lockedScrollY);
    lockedScrollY = 0;
  }

  /** Đóng CỨNG mọi popup + mở khoá cuộn (dùng sau khi lưu thành công) */
  function forceCloseGoalModals() {
    ['goalModal', 'goalConfirm'].forEach(id => {
      const n = el(id);
      if (n) n.classList.remove('show');
    });
    document.body.classList.remove('modal-open');
    document.body.style.top = '';
    if (lockedScrollY) window.scrollTo(0, lockedScrollY);
    lockedScrollY = 0;
  }

  let focusBeforeGoalForm = null;

  function openGoalForm(id) {
    if (!state.canEditGoals) return;
    if (!state.goalMonth) {
      state.goalMonth = el('monthInput').value || '';
      const m = /^(\d{4})-(\d{2})$/.exec(state.goalMonth);
      if (m) state.goalDays = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
    }
    if (!state.goalMonth) {
      setStatus('Đang tải dữ liệu, thử lại sau 1 giây.', true);
      return;
    }

    const goal = id ? state.goals.find(g => g.id === id) : null;
    const modal = el('goalModal');
    if (modal) {
      focusBeforeGoalForm = document.activeElement;
      el('goalModalTitle').textContent = goal ? 'Sửa mục tiêu' : 'Thêm mục tiêu';
      modal.classList.add('show');
      modal.scrollTop = 0;
    }
    lockBodyScroll();
    el('goalAddBtn').hidden = true;
    clearGoalError();

    el('goalId').value = goal ? goal.id : '';
    el('goalType').value = goal ? goal.type : 'tiet_kiem';
    el('goalAmount').value = goal ? String(goal.amount) : '';
    el('goalNote').value = goal ? (goal.note || '') : '';
    el('goalPeriod').value = 'month';
    el('goalFrom').value = monthStartISO();
    el('goalTo').value = monthEndISO();

    if (goal && goal.from && goal.to &&
      (goal.crossMonth || goal.from.d !== 1 || goal.to.d !== state.goalDays)) {
      el('goalPeriod').value = 'range';
      el('goalFrom').value = toISO(goal.from);
      el('goalTo').value = toISO(goal.to);
    }

    if (goal && goal.type === 'nhom') {
      const known = ['ăn uống', 'xăng xe', 'mua sắm', 'nhà cửa', 'sức khoẻ', 'giải trí'];
      if (known.includes(goal.category)) {
        el('goalCategory').value = goal.category;
        el('goalCategoryCustom').value = '';
      } else {
        el('goalCategory').value = '__custom';
        el('goalCategoryCustom').value = goal.category || '';
      }
    } else {
      el('goalCategory').value = 'ăn uống';
      el('goalCategoryCustom').value = '';
    }

    onGoalTypeChange();
    onGoalCategoryChange();
    onGoalPeriodChange();
    updateGoalMonthHint();
    updateGoalAmountPreview();
    el('goalSaveBtn').disabled = false;
    el('goalSaveBtn').textContent = 'Lưu mục tiêu';
    const first = el('goalType');
    if (first && modal) {
      try { first.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
  }

  function closeGoalForm() {
    const modal = el('goalModal');
    const wasOpen = !!(modal && modal.classList.contains('show'));
    if (modal) modal.classList.remove('show');
    unlockBodyScroll();
    el('goalAddBtn').hidden = !state.canEditGoals;
    const back = focusBeforeGoalForm;
    focusBeforeGoalForm = null;
    if (wasOpen) {
      if (back && back !== document.body) restoreFocus(back);
      else restoreFocus(el('goalAddBtn'));
    }
    el('goalId').value = '';
    el('goalMonthHint').textContent = '';
    el('goalType').value = 'tiet_kiem';
    el('goalAmount').value = '';
    el('goalNote').value = '';
    el('goalPeriod').value = 'month';
    el('goalFrom').value = '';
    el('goalTo').value = '';
    el('goalCategory').value = 'ăn uống';
    el('goalCategoryCustom').value = '';
    el('goalTypeHint').textContent = '';
    el('goalAmountPreview').textContent = '';
    el('goalSaveBtn').disabled = false;
    el('goalSaveBtn').textContent = 'Lưu mục tiêu';
    clearGoalError();
    onGoalTypeChange();
    onGoalCategoryChange();
    onGoalPeriodChange();
  }

  function onGoalTypeChange() {
    const type = el('goalType').value;
    el('goalCategoryWrap').hidden = type !== 'nhom';
    el('goalTypeHint').textContent = GOAL_TYPE_HINTS[type] || '';
  }

  function onGoalCategoryChange() {
    const custom = el('goalCategory').value === '__custom';
    el('goalCategoryCustom').hidden = !custom;
    if (custom) el('goalCategoryCustom').focus();
  }

  function onGoalPeriodChange() {
    const range = el('goalPeriod').value === 'range';
    el('goalRangeWrap').hidden = !range;
    if (range) {
      if (!el('goalFrom').value) el('goalFrom').value = monthStartISO();
      if (!el('goalTo').value) el('goalTo').value = monthEndISO();
    }
    updateGoalMonthHint();
    clearGoalError();
  }

  function setGoalAmount(n) {
    el('goalAmount').value = String(n);
    updateGoalAmountPreview();
  }

  function updateGoalAmountPreview() {
    const n = Number(el('goalAmount').value) || 0;
    el('goalAmountPreview').textContent = n > 0 ? 'Sẽ đặt: ' + money(n) : '';
  }

  function goalCategoryValue() {
    const sel = el('goalCategory').value;
    return sel === '__custom'
      ? String(el('goalCategoryCustom').value || '').trim()
      : sel;
  }

  async function saveGoal(event) {
    if (event) event.preventDefault();
    clearGoalError();

    const type = el('goalType').value;
    const amount = Number(el('goalAmount').value) || 0;
    if (amount <= 0) {
      setGoalError('Nhập số tiền lớn hơn 0.');
      return;
    }

    const period = el('goalPeriod').value;
    let from = '';
    let to = '';
    let month = state.goalMonth;
    if (period === 'range') {
      const fromIso = el('goalFrom').value;
      const toIso = el('goalTo').value;
      if (!fromIso || !toIso) {
        setGoalError('Chọn đủ Từ ngày và Đến ngày.');
        return;
      }
      if (fromIso > toIso) {
        setGoalError('Từ ngày phải trước hoặc bằng Đến ngày.');
        return;
      }
      // Kỳ được phép vượt tháng; Kỳ (tháng) đi theo Từ ngày
      month = fromIso.slice(0, 7);
      from = isoToVN(fromIso);
      to = isoToVN(toIso);
    }

    const category = type === 'nhom' ? goalCategoryValue() : '';
    if (type === 'nhom' && !category) {
      setGoalError('Chọn nhóm cho mục tiêu.');
      return;
    }

    const note = String(el('goalNote').value || '').trim();
    const editingId = el('goalId').value || '';
    const dup = state.goals.find(g =>
      g.id !== editingId &&
      g.type === type &&
      String(g.note || '').trim().toLowerCase() === note.toLowerCase() &&
      (type !== 'nhom' || String(g.category || '') === category));

    const payload = {
      action: 'save',
      id: editingId || undefined,
      sheetId: el('sheetSelect').value,
      type,
      month,
      amount,
      from,
      to,
      category,
      note
    };

    if (dup) {
      openGoalConfirm({
        title: 'Mục tiêu đã tồn tại',
        text: `Đã có mục tiêu "${note || 'cùng loại'}" trong tháng này.\nVẫn thêm mục tiêu mới?`,
        okText: 'Vẫn thêm',
        onOk: () => postGoalSave(payload)
      });
      return;
    }

    await postGoalSave(payload);
  }

  /** "2026-12" + delta → "2026-11" (tháng trước) */
  function shiftMonthKey(month, delta) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    if (!m) return '';
    const total = Number(m[1]) * 12 + (Number(m[2]) - 1) + delta;
    const y = Math.floor(total / 12);
    const mo = ((total % 12) + 12) % 12 + 1;
    return `${y}-${String(mo).padStart(2, '0')}`;
  }

  function monthLabel(month) {
    const m = /^(\d{4})-(\d{2})$/.exec(String(month || ''));
    return m ? `${m[2]}/${m[1]}` : String(month || '');
  }

  /** Copy mục tiêu từ tháng trước sang tháng đang xem (bỏ qua mục tiêu trùng) */
  function copyGoalsFromPrevMonth() {
    if (!state.canEditGoals) return;
    const month = state.goalMonth || el('monthInput').value || '';
    if (!month) {
      setStatus('Đang tải dữ liệu, thử lại sau 1 giây.', true);
      return;
    }
    const fromMonth = shiftMonthKey(month, -1);
    if (!fromMonth) return;

    openGoalConfirm({
      title: 'Copy mục tiêu tháng trước',
      text: `Copy mục tiêu từ tháng ${monthLabel(fromMonth)} sang ${monthLabel(month)}?\n` +
        'Mục tiêu đã có y hệt sẽ được bỏ qua.',
      okText: 'Copy',
      onOk: async () => {
        try {
          const data = await postJson('/api/goals', {
            action: 'copy',
            sheetId: el('sheetSelect').value,
            month,
            fromMonth
          });
          await loadStats();
          if (data.copied > 0) {
            showStatsToast(`✅ Đã copy ${data.copied} mục tiêu` +
              (data.skipped ? `, bỏ qua ${data.skipped}` : ''));
          } else if (data.skipped > 0) {
            showStatsToast('Mục tiêu đã có đủ, không cần copy');
          } else {
            showStatsToast('Tháng trước không có mục tiêu');
          }
        } catch (err) {
          setStatus(err.message || 'Không copy được mục tiêu.', true);
        }
      }
    });
  }

  async function postGoalSave(payload) {
    const btn = el('goalSaveBtn');
    btn.disabled = true;
    btn.textContent = 'Đang lưu...';

    try {
      await postJson('/api/goals', payload);
      closeGoalForm();
      forceCloseGoalModals();   // đóng cứng, tránh iOS giữ popup
      await loadStats();
      setStatus('Đã lưu mục tiêu.', false);
      showStatsToast('✅ Đã lưu mục tiêu');
    } catch (err) {
      setGoalError(err.message || 'Không lưu được mục tiêu.');
      btn.disabled = false;
      btn.textContent = 'Lưu mục tiêu';
    }
  }

  // ---------- Popup xác nhận + toast ----------
  let pendingConfirm = null;
  let focusBeforeConfirm = null;

  function restoreFocus(node) {
    if (!node || !node.focus || !document.contains(node)) return;
    if (node.offsetParent === null) return;
    try { node.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function openGoalConfirm(opts) {
    const o = opts || {};
    pendingConfirm = o;
    focusBeforeConfirm = document.activeElement;
    el('goalConfirmTitle').textContent = o.title || 'Xác nhận';
    el('goalConfirmText').textContent = o.text || '';
    el('goalConfirmYes').textContent = o.okText || 'Đồng ý';
    el('goalConfirm').classList.add('show');
    lockBodyScroll();
    el('goalConfirmYes').focus();
  }

  function closeGoalConfirm() {
    pendingConfirm = null;
    el('goalConfirm').classList.remove('show');
    unlockBodyScroll();
    const back = focusBeforeConfirm;
    focusBeforeConfirm = null;
    restoreFocus(back);
  }

  function runGoalConfirm() {
    const fn = pendingConfirm && pendingConfirm.onOk;
    closeGoalConfirm();
    if (typeof fn === 'function') fn();
  }

  let toastTimer = null;

  function showStatsToast(msg) {
    const box = el('statsToast');
    if (!box) return;
    box.textContent = msg;
    box.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => box.classList.remove('show'), 2200);
  }

  // ---------- Popup chúc mừng / cảnh báo mỗi chu kỳ ----------
  const POPUP_PREFIX = 'vet-goal-popup';
  const popupSeenMemory = new Set();
  const popupQueue = [];
  let popupShowing = false;

  function popupKey(g, kind) {
    return `${POPUP_PREFIX}:${g.id}:${g.fromText}:${g.toText}:${kind}`;
  }

  function popupSeen(key) {
    try { return localStorage.getItem(key) === '1'; } catch (e) { return popupSeenMemory.has(key); }
  }

  function markPopupSeen(key) {
    try { localStorage.setItem(key, '1'); } catch (e) { popupSeenMemory.add(key); }
  }

  /** Popup cần hiện cho mục tiêu này (hoặc null) */
  function popupFor(g) {
    const target = Number(g.target) || 0;
    const actual = Number(g.actual) || 0;
    const pct = Number(g.percent) || 0;
    const ended = g.daysLeft != null && Number(g.daysLeft) < 0;
    const title = g.title || 'Mục tiêu';

    if (g.mode === 'max') {
      if (actual > target) {
        return {
          kind: 'over',
          title: '⚠️ Vượt mục tiêu',
          text: `Mục tiêu "${title}" đã vượt: ${money(actual)} / ${money(target)} (${pct}%).`
        };
      }
      if (ended) {
        return {
          kind: 'done',
          title: '🎉 Đã giữ trong mức',
          text: `Hết kỳ "${title}": đã chi ${money(actual)} / ${money(target)} (${pct}%).`
        };
      }
      return null;
    }

    if (actual >= target) {
      return {
        kind: 'done',
        title: '🎉 Chúc mừng, đã đạt mục tiêu',
        text: `"${title}": đã có ${money(actual)} / ${money(target)} (${pct}%).`
      };
    }
    if (ended) {
      return {
        kind: 'warn',
        title: '⚠️ Hết kỳ, chưa đạt mục tiêu',
        text: `"${title}": đã có ${money(actual)} / ${money(target)} — còn thiếu ${money(Math.abs(Number(g.remaining) || 0))}.`
      };
    }
    return null;
  }

  function queueGoalPopups(list) {
    (list || []).forEach(g => {
      const p = popupFor(g);
      if (!p) return;
      const key = popupKey(g, p.kind);
      if (popupSeen(key)) return;
      popupQueue.push({ p, key });
    });
    showNextGoalPopup();
  }

  let focusBeforeCelebrate = null;

  function showNextGoalPopup() {
    if (popupShowing) return;
    const item = popupQueue.shift();
    if (!item) return;
    const box = el('goalCelebrate');
    if (!box) return;
    popupShowing = true;
    focusBeforeCelebrate = document.activeElement;
    markPopupSeen(item.key);
    el('goalCelebrateTitle').textContent = item.p.title;
    el('goalCelebrateText').textContent = item.p.text;
    box.classList.add('show');
    lockBodyScroll();
    restoreFocus(el('goalCelebrate').querySelector('.goal-save'));
  }

  function closeGoalCelebrate() {
    const box = el('goalCelebrate');
    if (box) box.classList.remove('show');
    popupShowing = false;
    unlockBodyScroll();
    const back = focusBeforeCelebrate;
    focusBeforeCelebrate = null;
    restoreFocus(back);
    setTimeout(showNextGoalPopup, 150);
  }

  function deleteGoal(id) {
    if (!id) return;
    const goal = state.goals.find(g => g.id === id);
    openGoalConfirm({
      title: 'Xoá mục tiêu?',
      text: `"${(goal && goal.title) || 'Mục tiêu'}" sẽ bị xoá khỏi danh sách.\nKhông hoàn tác được.`,
      okText: 'Xoá',
      onOk: () => doDeleteGoal(id)
    });
  }

  async function doDeleteGoal(id) {
    try {
      await postJson('/api/goals', { action: 'delete', id });
      await loadStats();
      setStatus('Đã xoá mục tiêu.', false);
      showStatsToast('🗑 Đã xoá mục tiêu');
    } catch (err) {
      setStatus(err.message || 'Không xoá được mục tiêu.', true);
    }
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

    if (title) title.textContent = '💰 Thu – Chi – Lời/Lỗ' + (data && data.monthLabel ? ' — ' + data.monthLabel : '');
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

  /** Đổi tháng nhanh bằng nút ‹ / › cạnh ô Tháng */
  function shiftMonth(delta) {
    const input = el('monthInput');
    if (!input) return;
    const m = /^(\d{4})-(\d{2})$/.exec(input.value || '');
    const now = new Date();
    const y = m ? Number(m[1]) : now.getFullYear();
    const mo = m ? Number(m[2]) : now.getMonth() + 1;
    const d = new Date(Date.UTC(y, mo - 1 + delta, 1));
    input.value = d.getUTCFullYear() + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
    loadStats();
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
        syncMonthToSheet(true);
        await loadTables();
        await loadStats();
      } catch (err) {
        setStatus(err.message || 'Không tải được dữ liệu.', true);
      }
    });
    el('tableSelect').addEventListener('change', loadStats);
    el('monthInput').addEventListener('change', loadStats);
    el('goalAmount').addEventListener('input', updateGoalAmountPreview);
    el('goalFrom').addEventListener('change', updateGoalMonthHint);
    el('goalTo').addEventListener('change', updateGoalMonthHint);

    // Esc: đóng popup xác nhận trước, rồi tới popup form
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if (el('goalConfirm').classList.contains('show')) closeGoalConfirm();
      else if (el('goalCelebrate').classList.contains('show')) closeGoalCelebrate();
      else if (el('goalModal').classList.contains('show')) closeGoalForm();
    });
  }

  // Các hàm gọi từ HTML (onclick/onchange/onsubmit)
  window.openGoalForm = openGoalForm;
  window.closeGoalForm = closeGoalForm;
  window.closeGoalConfirm = closeGoalConfirm;
  window.runGoalConfirm = runGoalConfirm;
  window.closeGoalCelebrate = closeGoalCelebrate;
  window.onGoalTypeChange = onGoalTypeChange;
  window.onGoalCategoryChange = onGoalCategoryChange;
  window.onGoalPeriodChange = onGoalPeriodChange;
  window.setGoalAmount = setGoalAmount;
  window.saveGoal = saveGoal;
  window.copyGoalsFromPrevMonth = copyGoalsFromPrevMonth;
  window.shiftMonth = shiftMonth;

  init();
})();
