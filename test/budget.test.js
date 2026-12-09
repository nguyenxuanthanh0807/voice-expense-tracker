// =====================================================
// TEST BUDGET — ngân sách tháng (hàm thuần, chỉ đọc)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { toAmount, monthlyBudget, budgetStatus } = require('../src/budget');

function summary(over) {
  return Object.assign({
    month: '2026-12',
    monthLabel: 'Tháng 12/2026',
    daysInMonth: 30,
    total: 100000,
    count: 5
  }, over || {});
}

test('toAmount — đọc số từ env/chuỗi', () => {
  assert.strictEqual(toAmount('3000000'), 3000000);
  assert.strictEqual(toAmount('3.000.000'), 3000000);
  assert.strictEqual(toAmount('3.000.000 đ'), 3000000);
  assert.strictEqual(toAmount(''), 0);
  assert.strictEqual(toAmount(null), 0);
  assert.strictEqual(toAmount('abc'), 0);
  assert.strictEqual(toAmount('-5000'), 0);
});

test('monthlyBudget — đọc env MONTHLY_BUDGET', () => {
  const old = process.env.MONTHLY_BUDGET;
  process.env.MONTHLY_BUDGET = '2500000';
  try {
    assert.strictEqual(monthlyBudget(), 2500000);
  } finally {
    if (old === undefined) delete process.env.MONTHLY_BUDGET;
    else process.env.MONTHLY_BUDGET = old;
  }
});

test('budgetStatus — chưa đặt ngân sách thì trả null', () => {
  assert.strictEqual(budgetStatus(summary(), 0), null);
  assert.strictEqual(budgetStatus(summary(), ''), null);
  assert.strictEqual(budgetStatus(null, 100000), null);
});

test('budgetStatus — còn dư, sắp chạm, vượt ngân sách', () => {
  const ok = budgetStatus(summary(), 200000);
  assert.strictEqual(ok.spent, 100000);
  assert.strictEqual(ok.remaining, 100000);
  assert.strictEqual(ok.percent, 50);
  assert.strictEqual(ok.status, 'ok');

  const warn = budgetStatus(summary({ total: 170000 }), 200000);
  assert.strictEqual(warn.percent, 85);
  assert.strictEqual(warn.status, 'warn');

  const over = budgetStatus(summary({ total: 250000 }), 200000);
  assert.strictEqual(over.remaining, -50000);
  assert.strictEqual(over.status, 'over');
});

test('budgetStatus — tháng hiện tại dự kiến theo nhịp chi', () => {
  const b = budgetStatus(summary(), 200000, {
    todayVN: '10/12/2026',
    nowMonth: '2026-12'
  });
  assert.strictEqual(b.isCurrent, true);
  assert.strictEqual(b.daysLeft, 20);
  assert.strictEqual(b.dailyAverage, 10000);
  assert.strictEqual(b.projected, 300000);
});

test('budgetStatus — tháng cũ không dự kiến, chỉ tính đã chi', () => {
  const b = budgetStatus(summary({ month: '2026-11' }), 200000, {
    todayVN: '10/12/2026',
    nowMonth: '2026-12'
  });
  assert.strictEqual(b.isCurrent, false);
  assert.strictEqual(b.daysLeft, 0);
  assert.strictEqual(b.projected, 100000);
});
