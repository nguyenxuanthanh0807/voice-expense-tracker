// =====================================================
// UI-TABLE — chọn bảng/tuần theo ngày ghi + xem trước bảng sẽ ghi
// (hàm thuần + đọc DOM; test được bằng node:test)
// =====================================================

/** Option bảng có khớp loại dữ liệu (income / expense) không */
function optionMatchesKind(opt, wantKind) {
  if (!opt) return false;
  if (opt.dataset && opt.dataset.kind) return opt.dataset.kind === wantKind;
  return optionMatchesKindByText(opt, wantKind);
}

/** Dự phòng khi option không có data-kind: đoán theo chữ trong nhãn */
function optionMatchesKindByText(opt, wantKind) {
  const txt = String(opt.textContent || '').toLowerCase();
  return txt.includes(wantKind === 'income' ? 'thu nhập' : 'chi phí');
}

/** Loại dữ liệu của bảng đang chọn trên <select> ('' nếu không rõ) */
function selectedTableKind(sel) {
  if (!sel || !sel.options) return '';
  const opt = sel.options[sel.selectedIndex] || sel.options.find(o => o.value === sel.value);
  const kind = opt && opt.dataset ? opt.dataset.kind : '';
  return kind === 'income' || kind === 'expense' ? kind : '';
}

/**
 * `type` gửi lên server: ưu tiên loại của bảng đang chọn.
 * Ca thật: câu "AHA 830k" bị parser đoán là expense, nhưng người dùng đang mở
 * bảng thu nhập → phải gửi income, nếu không server chặn/ghi nhầm bảng.
 * Người dùng nói RÕ loại mà bảng chọn khác (vd tab không có bảng thu nhập) thì
 * giữ lời nói để server báo "chọn lại bảng", không âm thầm ghi sai loại.
 */
function pickTypeForSubmit(data, tableSelect) {
  const selected = selectedTableKind(tableSelect);
  const parsed = (data && data.type) || '';
  if (!selected) return parsed || 'expense';
  const explicit = !!data && data.typeSource !== 'default';
  if (explicit && parsed && parsed !== selected) return parsed;
  return selected;
}

/** Module tuần dùng chung: browser nạp /shared/week.js trước, test Node require trực tiếp */
function sharedWeekLib() {
  if (typeof window !== 'undefined' && window.WeekLabels) return window.WeekLabels;
  if (typeof require === 'function') return require('../../shared/week.js');
  return null;
}

/** Ngày "9/1/2027" → tuần của tháng (1..5); 0 nếu thuộc tháng khác tab */
function weekOfDate(dateStr) {
  const m = /^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(String(dateStr || '').trim());
  if (!m) return 0;
  const day = Number(m[1]);
  const month = Number(m[2]);
  let year = m[3] ? Number(m[3]) : null;
  if (year != null && year < 100) year += 2000;
  if (!(month >= 1 && month <= 12) || day < 1) return 0;
  const tab = (typeof window !== 'undefined' && window.SHEET_MONTH) || null;
  const tabYear = tab && Number(tab.year) > 1900 ? Number(tab.year) : null;
  const lib = sharedWeekLib();
  if (year == null) {
    // Thiếu năm → ưu tiên tháng của tab đang mở (28/12 trong tab tháng 1 = 2026),
    // rồi mới tới năm hôm nay.
    if (tabYear != null) {
      const inferred = lib && lib.inferYear ? lib.inferYear(day, month, tab) : null;
      year = inferred != null ? inferred : tabYear;
    } else {
      const today = (window.SERVER_DATES && window.SERVER_DATES.today) || '';
      const y = /\/(\d{4})$/.exec(today);
      year = y ? Number(y[1]) : new Date().getFullYear();
    }
  }
  const owner = lib && lib.weekOwner ? lib.weekOwner(year, month, day) : null;
  if (!owner) return 0;
  // Đang mở tab tháng → chỉ trả tuần khi ngày thuộc đúng tháng/năm của tab
  if (tabYear != null && (owner.year !== tabYear || owner.month !== Number(tab.month))) return 0;
  return owner.week;
}

/**
 * Chọn bảng có kind khớp với loại dữ liệu (income / expense).
 * Nếu đang ở bảng tuần → tự chuyển sang đúng tuần của ngày ghi.
 * explicit = true (nói rõ "thu nhập" / bấm nút Thu nhập) mới được đổi loại;
 * không rõ thì GIỮ bảng người dùng đang mở — tránh ghi nhầm sang Tuần 01.
 */
function autoSelectTable(type, explicit, dateStr) {
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) return;
  const wantKind = type === 'income' ? 'income' : 'expense';
  const options = Array.from(sel.options || []);
  const current = options[sel.selectedIndex] || options.find(o => o.value === sel.value);

  // Đang ở bảng tuần → chuyển theo ngày (khớp bảng trong Sheet).
  // Khách đã tự chọn bảng/tuần (TABLE_PICKED) → giữ đúng bảng khách chọn.
  const picked = typeof window !== 'undefined' && window.TABLE_PICKED === true;
  const currentWeek = Number((current && current.dataset && current.dataset.week) || 0);
  const targetWeek = (!picked && currentWeek > 0) ? weekOfDate(dateStr) : 0;
  if (targetWeek > 0) {
    const weekOpts = options.filter(o => Number((o.dataset && o.dataset.week) || 0) === targetWeek);
    const target = weekOpts.find(o => optionMatchesKind(o, wantKind)) || weekOpts[0];
    if (target) { sel.value = target.value; return; }
  }

  // Đã chọn đúng loại (vd người dùng đang ở Tuần 03 để ghi chi phí) → giữ nguyên
  if (optionMatchesKind(current, wantKind)) return;
  if (explicit === false) return; // không có tín hiệu rõ → tôn trọng bảng đang chọn

  const pageKey = (typeof window !== 'undefined' && window.PAGE_TABLE_KEY) || '';
  const pageOpt = pageKey
    ? options.find(o => o.value === pageKey && optionMatchesKind(o, wantKind))
    : null;
  const opt = pageOpt || options.find(o => optionMatchesKind(o, wantKind));
  if (!opt) return;
  sel.value = opt.value;
}

/** Bỏ lựa chọn bảng thủ công (TABLE_PICKED) + tham số ?picked=1 trên URL */
function clearTablePicked() {
  if (typeof window !== 'undefined') window.TABLE_PICKED = false;
  try {
    if (typeof location === 'undefined' || !location.href) return;
    if (typeof URL !== 'function' || typeof history === 'undefined' ||
        typeof history.replaceState !== 'function') return;
    const url = new URL(location.href);
    if (url.searchParams.has('picked')) {
      url.searchParams.delete('picked');
      history.replaceState(null, '', url.pathname + url.search);
    }
  } catch (e) { /* trình duyệt cũ / test: bỏ qua */ }
}

/**
 * Khách tự chọn bảng tuần nhưng ngày ghi thuộc tuần khác → trả thông tin lệch,
 * null nếu khớp / không chọn tay / không phải bảng tuần.
 */
function pickedWeekMismatch() {
  const picked = typeof window !== 'undefined' && window.TABLE_PICKED === true;
  if (!picked) return null;
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) return null;
  const opt = sel.options ? (sel.options[sel.selectedIndex] || null) : null;
  const week = Number((opt && opt.dataset && opt.dataset.week) || 0);
  const dateInput = document.getElementById('pDate');
  const dateVal = (dateInput && dateInput.value) || '';
  const dateWeek = weekOfDate(dateVal);
  if (!(week > 0 && dateWeek > 0 && dateWeek !== week)) return null;
  return {
    week,
    dateWeek,
    day: String(dateVal).split(' ')[0],
    label: String((opt && opt.textContent) || '').trim()
  };
}

/** Hiện tên bảng sẽ ghi để người dùng soát trước khi bấm Ghi */
function updateTargetPreview() {
  const box = document.getElementById('writeTarget');
  if (!box) return;
  const sel = document.getElementById('tableSelect');
  if (!sel || sel.disabled) { box.textContent = ''; return; }
  const opt = sel.options ? (sel.options[sel.selectedIndex] || null) : null;
  const label = opt ? String(opt.textContent || '').trim() : '';
  if (!label) { box.textContent = ''; return; }

  let text = `📋 Sẽ ghi vào: ${label}`;

  // Khách tự chọn tuần nhưng ngày lại thuộc tuần khác → chỉ nhắc, vẫn ghi
  // vào bảng khách đang chọn (xem submitToSheet).
  const mm = pickedWeekMismatch();
  if (mm) {
    text += ` · ⚠️ ngày ${mm.day} thuộc Tuần ${String(mm.dateWeek).padStart(2, '0')} (vẫn ghi vào bảng đang chọn)`;
  }

  box.textContent = text;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    optionMatchesKind, autoSelectTable, selectedTableKind, pickTypeForSubmit,
    updateTargetPreview, weekOfDate, pickedWeekMismatch, clearTablePicked
  };
}
