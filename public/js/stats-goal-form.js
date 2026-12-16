// =====================================================
// STATS-GOAL-FORM — form thêm/sửa mục tiêu, khoá cuộn, lưu/copy
// =====================================================
'use strict';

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
