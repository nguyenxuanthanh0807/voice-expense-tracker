// =====================================================
// STATS-GOAL-POPUPS — xác nhận, toast, popup chúc mừng, xoá mục tiêu
// =====================================================
'use strict';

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
