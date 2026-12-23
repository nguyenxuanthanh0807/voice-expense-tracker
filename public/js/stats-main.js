// =====================================================
// STATS-MAIN — đổi tháng, khởi tạo trang, gắn hàm cho HTML
// =====================================================
'use strict';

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
      syncMonthToSheet(true);
      await loadStats();
    } catch (err) {
      setStatus(err.message || 'Không tải được dữ liệu.', true);
    }

    el('sheetSelect').addEventListener('change', async () => {
      try {
        await loadTables();
        syncMonthToSheet(true);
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
