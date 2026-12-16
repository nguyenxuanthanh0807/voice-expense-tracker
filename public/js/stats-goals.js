// =====================================================
// STATS-GOALS — hiển thị danh sách mục tiêu + mô tả tiến độ
// =====================================================
'use strict';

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
