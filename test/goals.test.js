// =====================================================
// TEST GOALS — mục tiêu (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const {
  GOAL_TYPES, monthBounds, validateGoalInput, parseGoalRow,
  goalOverlapsMonth, categoryTotal, goalTypeLabel, goalTitle,
  goalProgress, goalProgressList, shiftMonthParts
} = require('../src/goals');
const { pickGoalsToCopy } = require('../src/goals-store');

test('monthBounds — đầu/cuối tháng', () => {
  assert.deepStrictEqual(monthBounds('2026-12'), {
    from: { d: 1, m: 12, y: 2026 },
    to: { d: 31, m: 12, y: 2026 }
  });
  assert.deepStrictEqual(monthBounds('2026-02').to, { d: 28, m: 2, y: 2026 });
  assert.strictEqual(monthBounds('12/2026'), null);
  assert.strictEqual(monthBounds(''), null);
});

test('shiftMonthParts — giữ ngày, kẹp theo cuối tháng', () => {
  assert.deepStrictEqual(
    shiftMonthParts({ d: 31, m: 1, y: 2026 }, 1),
    { d: 28, m: 2, y: 2026 }
  );
  assert.deepStrictEqual(
    shiftMonthParts({ d: 15, m: 12, y: 2026 }, 1),
    { d: 15, m: 1, y: 2027 }
  );
  assert.deepStrictEqual(
    shiftMonthParts({ d: 31, m: 12, y: 2026 }, -11),
    { d: 31, m: 1, y: 2026 }
  );
  assert.strictEqual(shiftMonthParts({ d: 0, m: 1, y: 2026 }, 1), null);
});

test('validateGoalInput — hợp lệ, mặc định cả tháng', () => {
  const r = validateGoalInput({
    type: 'chi_tieu', month: '2026-12', amount: 3000000
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value.amount, 3000000);
  assert.deepStrictEqual(r.value.from, { d: 1, m: 12, y: 2026 });
  assert.deepStrictEqual(r.value.to, { d: 31, m: 12, y: 2026 });
});

test('validateGoalInput — chấp nhận khoảng ngày trong tháng', () => {
  const r = validateGoalInput({
    type: 'tiet_kiem', month: '2026-12', amount: 1000000,
    from: '10/12/2026', to: '20/12/2026'
  });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.value.from, { d: 10, m: 12, y: 2026 });
  assert.deepStrictEqual(r.value.to, { d: 20, m: 12, y: 2026 });
});

test('validateGoalInput — từ chối dữ liệu sai', () => {
  assert.strictEqual(validateGoalInput({ type: 'chi_tieu', month: '2026-13', amount: 1 }).ok, false);
  assert.strictEqual(validateGoalInput({ type: 'sai', month: '2026-12', amount: 1 }).ok, false);
  assert.strictEqual(validateGoalInput({ type: 'chi_tieu', month: '2026-12', amount: 0 }).ok, false);
  assert.strictEqual(validateGoalInput({ type: 'chi_tieu', month: '2026-12', amount: -5 }).ok, false);
  assert.strictEqual(validateGoalInput({
    type: 'chi_tieu', month: '2026-12', amount: 1000,
    from: '20/12/2026', to: '10/12/2026'
  }).ok, false);
  assert.strictEqual(validateGoalInput({
    type: 'nhom', month: '2026-12', amount: 1000
  }).ok, false);
  // Kỳ quá dài (hơn 12 tháng) bị chặn
  assert.strictEqual(validateGoalInput({
    type: 'tiet_kiem', month: '2026-12', amount: 1000,
    from: '1/12/2026', to: '31/12/2027'
  }).ok, false);
  // Ngày rác
  assert.strictEqual(validateGoalInput({
    type: 'tiet_kiem', month: '2026-12', amount: 1000,
    from: 'không phải ngày', to: '31/12/2026'
  }).ok, false);
});

test('validateGoalInput — chấp nhận kỳ vượt tháng, Kỳ theo Từ ngày', () => {
  const r = validateGoalInput({
    type: 'tiet_kiem', month: '2026-12', amount: 5000000,
    from: '1/12/2026', to: '31/1/2027'
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.value.month, '2026-12');
  assert.deepStrictEqual(r.value.from, { d: 1, m: 12, y: 2026 });
  assert.deepStrictEqual(r.value.to, { d: 31, m: 1, y: 2027 });

  // Từ ngày ở tháng khác → Kỳ đi theo Từ ngày
  const prev = validateGoalInput({
    type: 'chi_tieu', month: '2026-12', amount: 1000,
    from: '30/11/2026', to: '10/12/2026'
  });
  assert.strictEqual(prev.ok, true);
  assert.strictEqual(prev.value.month, '2026-11');
});

test('parseGoalRow — đọc dòng hợp lệ, bỏ dòng xoá/trống', () => {
  const row = [
    'g-1', 'chi_tieu', '2026-12', '01/12/2026', '31/12/2026',
    '3.000.000', '', 'tháng 12', '09/12/2026 20:00', 'a@b.c'
  ];
  const g = parseGoalRow(row);
  assert.strictEqual(g.id, 'g-1');
  assert.strictEqual(g.type, 'chi_tieu');
  assert.strictEqual(g.amount, 3000000);
  assert.deepStrictEqual(g.from, { d: 1, m: 12, y: 2026 });

  assert.strictEqual(parseGoalRow(['', 'chi_tieu', '2026-12']), null);
  assert.strictEqual(parseGoalRow(['g-2', 'deleted', '2026-12']), null);
  assert.strictEqual(parseGoalRow(['g-3', 'chi_tieu', '2026-12', '', '', 0]), null);
  assert.strictEqual(parseGoalRow(['g-4', 'chi_tieu', 'bad-month', '', '', 1000]), null);
});

test('parseGoalRow — đọc được dòng có kỳ vượt tháng', () => {
  const g = parseGoalRow([
    'g-x', 'tiet_kiem', '2026-12', '01/12/2026', '31/01/2027',
    '5.000.000', '', 'Testtt', '09/12/2026 20:00', 'a@b.c'
  ]);
  assert.ok(g);
  assert.deepStrictEqual(g.from, { d: 1, m: 12, y: 2026 });
  assert.deepStrictEqual(g.to, { d: 31, m: 1, y: 2027 });
});

test('goalOverlapsMonth — mục tiêu hiện ở mọi tháng trong kỳ', () => {
  const goal = { from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 1, y: 2027 } };
  assert.strictEqual(goalOverlapsMonth(goal, '2026-12'), true);
  assert.strictEqual(goalOverlapsMonth(goal, '2027-01'), true);
  assert.strictEqual(goalOverlapsMonth(goal, '2026-11'), false);
  assert.strictEqual(goalOverlapsMonth(goal, '2027-02'), false);
  assert.strictEqual(goalOverlapsMonth(goal, 'bad-month'), false);
  assert.strictEqual(goalOverlapsMonth(null, '2026-12'), false);
});

test('goalProgress — cờ crossMonth khi kỳ vượt tháng', () => {
  const cross = goalProgress({
    id: 'g', type: 'tiet_kiem', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 1, y: 2027 }
  }, { income: 0, expense: 0, notes: [], hasIncome: true });
  assert.strictEqual(cross.crossMonth, true);

  const same = goalProgress({
    id: 'g2', type: 'tiet_kiem', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, { income: 0, expense: 0, notes: [], hasIncome: true });
  assert.strictEqual(same.crossMonth, false);
});

test('categoryTotal — khớp nhóm có dấu/không dấu', () => {
  const notes = [
    { note: 'Mì cay', total: 50000 },
    { note: 'Xăng', total: 100000 },
    { note: 'Cà phê', total: 30000 }
  ];
  assert.strictEqual(categoryTotal(notes, 'ăn uống'), 80000);
  assert.strictEqual(categoryTotal(notes, 'xăng xe'), 100000);
  assert.strictEqual(categoryTotal(notes, 'Mì'), 50000);
  assert.strictEqual(categoryTotal(notes, 'không có'), 0);
});

test('goalTitle — tên khách đặt hiện làm tiêu đề, loại hiện riêng', () => {
  assert.strictEqual(goalTitle({ type: 'tiet_kiem', note: 'Đi du lịch' }), 'Đi du lịch');
  assert.strictEqual(goalTypeLabel({ type: 'tiet_kiem' }), 'Tiết kiệm');

  assert.strictEqual(goalTitle({ type: 'chi_tieu', note: '' }), 'Chi tiêu tối đa');
  assert.strictEqual(goalTypeLabel({ type: 'chi_tieu' }), 'Chi tiêu tối đa');

  const group = { type: 'nhom', note: 'Ăn ngoài', category: 'ăn uống' };
  assert.strictEqual(goalTitle(group), 'Ăn ngoài');
  assert.strictEqual(goalTypeLabel(group), 'Chi tối đa: ăn uống');
});

test('goalProgress — tiết kiệm tính trên tổng thu, KHÔNG trừ chi', () => {
  const g = goalProgress({
    id: 'g', type: 'tiet_kiem', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, {
    income: 3000000, expense: 2400000, notes: [], hasIncome: true,
    today: '20/12/2026'
  });
  assert.strictEqual(g.actual, 3000000);          // = thu, không phải thu − chi
  assert.strictEqual(g.remaining, -2000000);
  assert.strictEqual(g.income, 3000000);
  assert.strictEqual(g.expense, 2400000);         // vẫn trả về để tham khảo
  assert.strictEqual(g.mode, 'min');
  assert.strictEqual(g.status, 'good');
  assert.strictEqual(g.daysLeft, 11);
});

test('goalProgress — tiết kiệm chưa đạt: còn thiếu + số ngày còn lại', () => {
  const g = goalProgress({
    id: 'g', type: 'tiet_kiem', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, {
    income: 415000, expense: 852000, notes: [], hasIncome: true,
    today: '24/12/2026'
  });
  assert.strictEqual(g.actual, 415000);
  assert.strictEqual(g.income, 415000);
  assert.strictEqual(g.expense, 852000);
  assert.strictEqual(g.remaining, 585000);
  assert.strictEqual(g.status, 'info');
  assert.strictEqual(g.daysLeft, 7);
});

test('goalProgress — daysLeft âm khi đã qua ngày kết thúc', () => {
  const g = goalProgress({
    id: 'g', type: 'thu_nhap', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, { income: 0, expense: 0, notes: [], hasIncome: true, today: '1/1/2027' });
  assert.strictEqual(g.daysLeft, -1);
});

test('goalProgress — không truyền today thì daysLeft = null', () => {
  const g = goalProgress({
    id: 'g', type: 'tiet_kiem', amount: 1000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, { income: 0, expense: 0, notes: [], hasIncome: true });
  assert.strictEqual(g.daysLeft, null);
});

test('goalProgress — chi tiêu vượt', () => {
  const g = goalProgress({
    id: 'g', type: 'chi_tieu', amount: 1000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, { income: 0, expense: 1200000, notes: [], hasIncome: false });
  assert.strictEqual(g.actual, 1200000);
  assert.strictEqual(g.remaining, -200000);
  assert.strictEqual(g.mode, 'max');
  assert.strictEqual(g.status, 'over');
});

test('goalProgress — thu nhập và theo nhóm', () => {
  const income = goalProgress({
    id: 'g1', type: 'thu_nhap', amount: 10000000,
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, { income: 8500000, expense: 0, notes: [], hasIncome: true });
  assert.strictEqual(income.actual, 8500000);
  assert.strictEqual(income.status, 'warn');

  const group = goalProgress({
    id: 'g2', type: 'nhom', amount: 1000000, category: 'ăn uống',
    from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 }
  }, {
    income: 0, expense: 850000, hasIncome: true,
    notes: [{ note: 'Mì cay', total: 850000 }]
  });
  assert.strictEqual(group.actual, 850000);
  assert.strictEqual(group.status, 'warn');
  assert.match(group.title, /ăn uống/);
});

test('goalProgressList — trả đủ danh sách', () => {
  const list = goalProgressList([
    { id: 'a', type: 'chi_tieu', amount: 1000, from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 } },
    { id: 'b', type: 'thu_nhap', amount: 1000, from: { d: 1, m: 12, y: 2026 }, to: { d: 31, m: 12, y: 2026 } }
  ], { income: 500, expense: 200, notes: [], hasIncome: true });
  assert.strictEqual(list.length, 2);
  assert.strictEqual(list[0].actual, 200);
  assert.strictEqual(list[1].actual, 500);
});

test('GOAL_TYPES — đúng 4 loại', () => {
  assert.deepStrictEqual(GOAL_TYPES, ['tiet_kiem', 'chi_tieu', 'thu_nhap', 'nhom']);
});

test('pickGoalsToCopy — tab mới lấy mục tiêu tháng trước từ tab khác (đổi tháng)', () => {
  const dec = { d: 1, m: 12, y: 2026 };
  const decEnd = { d: 31, m: 12, y: 2026 };
  const jan = { d: 1, m: 1, y: 2027 };
  const janEnd = { d: 31, m: 1, y: 2027 };
  const all = [
    { id: '1194278633:g-1', from: dec, to: decEnd },      // tháng 12, tab production
    { id: '800:g-2', from: dec, to: decEnd },             // tháng 12, tab khác
    { id: '900:g-3', from: jan, to: janEnd }              // đã có ở tab mới
  ];

  const out = pickGoalsToCopy(all, { month: '2027-01', fromMonth: '2026-12', prefix: '900:' });
  assert.deepStrictEqual(out.target.map(g => g.id), ['900:g-3']);
  assert.deepStrictEqual(out.source.map(g => g.id).sort(), ['1194278633:g-1', '800:g-2']);
});

test('pickGoalsToCopy — có mục tiêu cùng tab tháng trước thì chỉ lấy cùng tab', () => {
  const dec = { d: 1, m: 12, y: 2026 };
  const decEnd = { d: 31, m: 12, y: 2026 };
  const all = [
    { id: '900:g-1', from: dec, to: decEnd },
    { id: '1194278633:g-2', from: dec, to: decEnd }
  ];
  const out = pickGoalsToCopy(all, { month: '2027-01', fromMonth: '2026-12', prefix: '900:' });
  assert.deepStrictEqual(out.source.map(g => g.id), ['900:g-1']);
  assert.deepStrictEqual(out.target, []);
});
