// =====================================================
// GOALS — mục tiêu chi tiêu / tiết kiệm / thu nhập / theo nhóm
// Hàm THUẦN (không I/O). Dữ liệu đọc/ghi ở src/goals-store.js.
// =====================================================

const { normalizeCell, parseMoneyCell } = require('./tables');
const { parseDateParts } = require('./stats');

const GOAL_TYPES = ['tiet_kiem', 'chi_tieu', 'thu_nhap', 'nhom'];
const GOAL_LABELS = {
  tiet_kiem: 'Tiết kiệm',
  chi_tieu: 'Chi tiêu tối đa',
  thu_nhap: 'Thu nhập',
  nhom: 'Chi tối đa theo nhóm'
};
const GOAL_HEADERS = [
  'ID', 'Loại', 'Kỳ', 'Từ ngày', 'Đến ngày', 'Đích',
  'Nhóm', 'Tên mục tiêu', 'Cập nhật lúc', 'Người cập nhật'
];

// Nhóm gợi ý → từ khoá để đối chiếu với cột "Nội dung" trong Sheet.
const CATEGORY_GROUPS = {
  'ăn uống': [
    'ăn', 'mì', 'cơm', 'bánh', 'phở', 'hủ tiếu', 'cháo', 'bún', 'miến',
    'cà phê', 'trà sữa', 'chợ', 'thịt', 'rau', 'trứng', 'sữa', 'xôi', 'nem'
  ],
  'xăng xe': ['xăng', 'xe', 'gửi xe', 'sửa xe', 'ship', 'chạy'],
  'mua sắm': ['quần', 'áo', 'uniqlo', 'giày', 'dép', 'túi', 'mua'],
  'nhà cửa': ['nhà', 'trọ', 'điện', 'nước', 'internet', 'wifi'],
  'sức khoẻ': ['thuốc', 'triệt', 'cắt tóc', 'khám', 'bệnh', 'vitamin'],
  'giải trí': ['phim', 'game', 'du lịch', 'khách sạn', 'cà phê']
};

/** Bỏ dấu tiếng Việt để so khớp linh hoạt */
function foldVN(v) {
  return String(v == null ? '' : v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

const GROUP_KEYWORDS = (() => {
  const out = {};
  for (const [name, words] of Object.entries(CATEGORY_GROUPS)) {
    out[foldVN(name)] = words.map(foldVN);
  }
  return out;
})();

function monthBounds(month) {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(String(month || '').trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return { from: { d: 1, m: mo, y }, to: { d: last, m: mo, y } };
}

function dayKey(p) {
  return p.y * 10000 + p.m * 100 + p.d;
}

/** Số ngày giữa 2 mốc (b - a); dùng Date.UTC để qua tháng/năm vẫn đúng */
function dayDiff(a, b) {
  const ms = Date.UTC(b.y, b.m - 1, b.d) - Date.UTC(a.y, a.m - 1, a.d);
  return Math.round(ms / 86400000);
}

function formatDate(p) {
  return p ? `${p.d}/${p.m}/${p.y}` : '';
}

/** "dd/mm/yyyy" | "yyyy-mm-dd" | {d,m,y} → {d,m,y} */
function parseGoalDate(v) {
  if (v && typeof v === 'object' && v.d && v.m && v.y) {
    return { d: Number(v.d), m: Number(v.m), y: Number(v.y) };
  }
  const s = String(v == null ? '' : v).trim();
  const iso = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) return { d: Number(iso[3]), m: Number(iso[2]), y: Number(iso[1]) };
  return parseDateParts(s);
}

// Kỳ mục tiêu được phép vượt tháng (vd 1/12/2026 – 31/1/2027),
// nhưng chặn nhập nhầm quá dài.
const MAX_GOAL_MONTHS = 12;
const MAX_GOAL_DAYS = 370;

function pad2(n) {
  return String(n).padStart(2, '0');
}

/** Ngày đủ hợp lệ để tính toán (chặn {d:0}, năm 0000, tháng 13...) */
function isValidParts(p) {
  return !!p &&
    Number.isInteger(p.d) && Number.isInteger(p.m) && Number.isInteger(p.y) &&
    p.d >= 1 && p.d <= 31 &&
    p.m >= 1 && p.m <= 12 &&
    p.y >= 1900 && p.y <= 2200;
}

/** "2026-12" từ {d,m,y} */
function monthOf(p) {
  return isValidParts(p) ? `${p.y}-${pad2(p.m)}` : '';
}

/** Cộng `delta` tháng, giữ ngày và kẹp theo cuối tháng. */
function shiftMonthParts(p, delta) {
  if (!isValidParts(p) || !Number.isInteger(delta)) return null;
  const total = p.y * 12 + p.m - 1 + delta;
  const y = Math.floor(total / 12), m = ((total % 12) + 12) % 12 + 1;
  return { d: Math.min(p.d, new Date(Date.UTC(y, m, 0)).getUTCDate()), m, y };
}

/** Mục tiêu có kỳ giao với tháng "YYYY-MM" không (để hiện ở mọi tháng trong kỳ) */
function goalOverlapsMonth(goal, month) {
  const bounds = monthBounds(month);
  if (!goal || !bounds) return false;
  if (!isValidParts(goal.from) || !isValidParts(goal.to)) return false;
  return dayKey(goal.from) <= dayKey(bounds.to) && dayKey(goal.to) >= dayKey(bounds.from);
}

/**
 * Đọc 1 dòng trong tab MỤC TIÊU.
 * @returns {object|null} null nếu dòng trống/không hợp lệ/đã xoá
 */
function parseGoalRow(row) {
  const r = row || [];
  const id = String(r[0] == null ? '' : r[0]).trim();
  const type = normalizeCell(r[1]);
  const month = String(r[2] == null ? '' : r[2]).trim();
  if (!id || !GOAL_TYPES.includes(type)) return null;

  const bounds = monthBounds(month);
  if (!bounds) return null;

  const from = parseGoalDate(r[3]) || bounds.from;
  const to = parseGoalDate(r[4]) || bounds.to;
  if (!isValidParts(from) || !isValidParts(to)) return null;
  if (dayKey(from) > dayKey(to)) return null;

  const amount = parseMoneyCell(r[5]);
  if (!Number.isFinite(amount) || amount <= 0) return null;

  return {
    id,
    type,
    month,
    from,
    to,
    amount: Math.round(amount),
    category: String(r[6] == null ? '' : r[6]).trim(),
    note: String(r[7] == null ? '' : r[7]).trim(),
    updatedAt: String(r[8] == null ? '' : r[8]).trim(),
    updatedBy: String(r[9] == null ? '' : r[9]).trim()
  };
}

/**
 * Kiểm tra dữ liệu form trước khi ghi.
 * @returns {{ok:true,value:object}|{ok:false,error:string}}
 */
function validateGoalInput(input) {
  const src = input || {};
  const rawMonth = String(src.month == null ? '' : src.month).trim();

  const type = String(src.type == null ? '' : src.type).trim();
  if (!GOAL_TYPES.includes(type)) {
    return { ok: false, error: 'Loại mục tiêu không hợp lệ.' };
  }

  const amount = parseMoneyCell(src.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return { ok: false, error: 'Số tiền phải lớn hơn 0.' };
  }

  const hasFrom = src.from != null && String(src.from).trim() !== '';
  const hasTo = src.to != null && String(src.to).trim() !== '';
  const fromIn = hasFrom ? parseGoalDate(src.from) : null;
  const toIn = hasTo ? parseGoalDate(src.to) : null;
  if ((hasFrom && !isValidParts(fromIn)) || (hasTo && !isValidParts(toIn))) {
    return { ok: false, error: 'Ngày không hợp lệ (cần dạng dd/mm/yyyy).' };
  }

  // Kỳ đi theo Từ ngày: mục tiêu 1/12/2026–31/1/2027 thuộc tháng 12/2026
  if (rawMonth && !monthBounds(rawMonth)) {
    return { ok: false, error: 'Tháng không hợp lệ (cần dạng YYYY-MM).' };
  }
  const month = isValidParts(fromIn) ? monthOf(fromIn) : rawMonth;
  const bounds = monthBounds(month);
  if (!bounds) return { ok: false, error: 'Tháng không hợp lệ (cần dạng YYYY-MM).' };

  const from = isValidParts(fromIn) ? fromIn : bounds.from;
  const to = isValidParts(toIn) ? toIn : bounds.to;
  if (dayKey(from) > dayKey(to)) {
    return { ok: false, error: 'Từ ngày phải trước hoặc bằng Đến ngày.' };
  }
  if (dayDiff(from, to) > MAX_GOAL_DAYS) {
    return { ok: false, error: `Kỳ mục tiêu tối đa ${MAX_GOAL_MONTHS} tháng.` };
  }

  let category = '';
  if (type === 'nhom') {
    category = String(src.category == null ? '' : src.category).trim().slice(0, 60);
    if (!category) return { ok: false, error: 'Chọn nhóm cho mục tiêu.' };
  }

  return {
    ok: true,
    value: {
      month,
      type,
      from,
      to,
      amount: Math.round(amount),
      category,
      note: String(src.note == null ? '' : src.note).trim().slice(0, 200)
    }
  };
}

/** Chuẩn hoá để so khớp theo từ (tránh "an" khớp trong "xang") */
function normalizeForMatch(v) {
  return foldVN(v).replace(/[^a-z0-9]+/g, ' ').trim();
}

function escapeRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Từ khoá của 1 nhóm (hoặc chính tên nhóm nếu là nhóm tự nhập) */
function categoryKeywords(category) {
  const key = normalizeForMatch(category);
  if (!key) return [];
  const list = GROUP_KEYWORDS[key] || [key];
  return list.map(normalizeForMatch).filter(Boolean);
}

/** Tổng tiền các ghi chú khớp nhóm (so khớp theo từ, không theo chuỗi con) */
function categoryTotal(notes, category) {
  const kws = categoryKeywords(category);
  if (kws.length === 0) return 0;
  let total = 0;
  for (const n of (notes || [])) {
    const note = normalizeForMatch(n.note);
    if (kws.some(k => new RegExp(`(^|\\s)${escapeRegex(k)}(\\s|$)`).test(note))) {
      total += Number(n.total) || 0;
    }
  }
  return total;
}

function goalTypeLabel(goal) {
  if (goal.type === 'nhom') return `Chi tối đa: ${goal.category}`;
  return GOAL_LABELS[goal.type] || 'Mục tiêu';
}

/** Tên khách đặt (note) hiện làm tiêu đề; không có thì lấy loại mục tiêu */
function goalTitle(goal) {
  const note = String(goal.note || '').trim();
  return note || goalTypeLabel(goal);
}

/**
 * Tính tiến độ 1 mục tiêu.
 * @param {object} goal
 * @param {object} data { expense, income, notes, hasIncome, today }
 *   `today` = "dd/mm/yyyy" theo giờ VN (để tính số ngày còn lại)
 */
function goalProgress(goal, data) {
  const expense = Number(data.expense) || 0;
  const income = Number(data.income) || 0;
  const notes = data.notes || [];

  let actual = 0;
  let mode = 'min';                 // min = đạt tối thiểu, max = không vượt
  switch (goal.type) {
    case 'tiet_kiem':
      // "Để dành" tính trên TỔNG THU NHẬP (không trừ chi tiêu)
      actual = income;
      mode = 'min';
      break;
    case 'chi_tieu':
      actual = expense;
      mode = 'max';
      break;
    case 'thu_nhap':
      actual = income;
      mode = 'min';
      break;
    case 'nhom':
      actual = categoryTotal(notes, goal.category);
      mode = 'max';
      break;
    default:
      break;
  }

  const target = goal.amount;
  const percent = target > 0 ? Math.round((actual / target) * 100) : 0;
  const remaining = target - actual;

  let status;
  if (mode === 'min') {
    status = actual >= target ? 'good' : percent >= 80 ? 'warn' : 'info';
  } else {
    status = actual > target ? 'over' : percent >= 80 ? 'warn' : 'good';
  }

  // Còn bao nhiêu ngày tới ngày kết thúc (âm = đã hết kỳ)
  const today = data.today ? parseGoalDate(data.today) : null;
  const daysLeft = today && goal.to ? dayDiff(today, goal.to) : null;

  // Kỳ vượt quá 1 tháng (vd 1/12–31/1) → client hiện cảnh báo số liệu
  const crossMonth = isValidParts(goal.from) && isValidParts(goal.to) &&
    (goal.from.y !== goal.to.y || goal.from.m !== goal.to.m);

  return {
    ...goal,
    title: goalTitle(goal),
    typeLabel: goalTypeLabel(goal),
    actual,
    target,
    percent,
    remaining,
    daysLeft,
    crossMonth,
    mode,
    status,
    income,
    expense,
    hasIncome: data.hasIncome !== false,
    fromText: formatDate(goal.from),
    toText: formatDate(goal.to)
  };
}

function goalProgressList(goals, data) {
  return (goals || []).map(g => goalProgress(g, data));
}
module.exports = {
  GOAL_TYPES, GOAL_LABELS, GOAL_HEADERS, CATEGORY_GROUPS, MAX_GOAL_MONTHS, MAX_GOAL_DAYS,
  foldVN, monthBounds, formatDate, parseGoalDate, isValidParts, monthOf, shiftMonthParts, goalOverlapsMonth,
  parseGoalRow, validateGoalInput, categoryKeywords, categoryTotal,
  goalTypeLabel, goalTitle, goalProgress, goalProgressList
};
