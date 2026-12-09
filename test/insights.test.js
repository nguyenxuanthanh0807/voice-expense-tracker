// =====================================================
// TEST INSIGHTS — gợi ý chi tiêu bằng rule (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');
require('../test-support/env');

const { buildInsights, shortNote, MAX_INSIGHTS } = require('../src/insights');

function summary(over) {
  return Object.assign({
    month: '2026-12',
    monthLabel: 'Tháng 12/2026',
    daysInMonth: 31,
    total: 1000000,
    count: 10,
    average: 100000,
    max: 300000,
    byWeek: [
      { week: 1, total: 200000, count: 2 },
      { week: 2, total: 800000, count: 8 }
    ],
    topNotes: [
      { note: 'Xăng', total: 400000, count: 6 },
      { note: 'Cà phê', total: 100000, count: 4 }
    ],
    byPayer: { anh: 700000, em: 300000, unknown: 0 },
    previous: { month: '2026-11', monthLabel: 'Tháng 11/2026', total: 800000, count: 8 }
  }, over || {});
}

test('buildInsights — tháng chưa có chi thì trả gợi ý nhẹ nhàng', () => {
  const list = buildInsights(summary({ total: 0, count: 0, topNotes: [], byWeek: [] }));
  assert.strictEqual(list.length, 1);
  assert.strictEqual(list[0].level, 'info');
  assert.match(list[0].text, /chưa có khoản chi/i);
});

test('buildInsights — tăng so với tháng trước là cảnh báo', () => {
  const list = buildInsights(summary());
  const hit = list.find(i => /tăng/.test(i.title));
  assert.ok(hit);
  assert.strictEqual(hit.level, 'warn');
  assert.match(hit.text, /\+?25%/);
});

test('buildInsights — giảm so với tháng trước là tin tốt', () => {
  const list = buildInsights(summary({
    total: 600000,
    topNotes: [],
    byWeek: [{ week: 1, total: 600000, count: 10 }],
    max: 100000,
    byPayer: null,
    previous: { month: '2026-11', monthLabel: 'Tháng 11/2026', total: 800000, count: 8 }
  }));
  const hit = list.find(i => /giảm/.test(i.title));
  assert.ok(hit);
  assert.strictEqual(hit.level, 'good');
});

test('buildInsights — top nội dung chiếm >=40% là cảnh báo', () => {
  const list = buildInsights(summary({
    topNotes: [{ note: 'Xăng', total: 600000, count: 6 }]
  }));
  const hit = list.find(i => i.title === 'Nội dung chi lớn nhất');
  assert.ok(hit);
  assert.strictEqual(hit.level, 'warn');
  assert.match(hit.text, /60%/);
});

test('buildInsights — tuần chi cao hơn 40% trung bình', () => {
  const list = buildInsights(summary());
  const hit = list.find(i => /Tuần 2/.test(i.title));
  assert.ok(hit);
  assert.strictEqual(hit.level, 'warn');
  assert.match(hit.text, /300%/);
});

test('buildInsights — khoản nhỏ lặp lại >=5 lần', () => {
  const list = buildInsights(summary());
  const hit = list.find(i => i.title === 'Chi nhỏ lặp lại');
  assert.ok(hit);
  assert.match(hit.text, /Xăng/);
  assert.match(hit.text, /6 lần/);
});

test('buildInsights — một khoản chiếm >=25% tổng chi', () => {
  const list = buildInsights(summary());
  const hit = list.find(i => i.title === 'Có khoản chi lớn');
  assert.ok(hit);
  assert.match(hit.text, /300\.000/);
  assert.match(hit.text, /30%/);
});

test('buildInsights — ngân sách vượt là cảnh báo đầu tiên', () => {
  const list = buildInsights(summary({
    budget: {
      amount: 800000, spent: 1000000, remaining: -200000, percent: 125,
      status: 'over', isCurrent: false, daysLeft: 0, projected: 1000000
    }
  }));
  assert.strictEqual(list[0].title, 'Đã vượt ngân sách');
  assert.strictEqual(list[0].level, 'warn');
  assert.match(list[0].text, /vượt/);
});

test('buildInsights — sắp chạm ngân sách', () => {
  const list = buildInsights(summary({
    budget: {
      amount: 1000000, spent: 850000, remaining: 150000, percent: 85,
      status: 'warn', isCurrent: false, daysLeft: 0, projected: 850000
    }
  }));
  assert.ok(list.some(i => i.title === 'Sắp chạm ngân sách'));
});

test('buildInsights — trong tầm ngân sách là tin tốt', () => {
  const list = buildInsights(summary({
    topNotes: [],
    byWeek: [{ week: 1, total: 1000000, count: 10 }],
    max: 100000,
    previous: null,
    byPayer: null,
    budget: {
      amount: 2000000, spent: 1000000, remaining: 1000000, percent: 50,
      status: 'ok', isCurrent: true, daysLeft: 20, projected: 1500000
    }
  }), { todayVN: '10/12/2026', nowMonth: '2026-12' });
  const hit = list.find(i => i.title === 'Trong tầm ngân sách');
  assert.ok(hit);
  assert.strictEqual(hit.level, 'good');
});

test('buildInsights — không lặp "khoản lớn" khi đã là top nội dung', () => {
  const list = buildInsights(summary({
    topNotes: [{ note: 'Mì cay', total: 300000, count: 1 }],
    byWeek: [{ week: 1, total: 1000000, count: 10 }],
    previous: null,
    byPayer: null
  }));
  assert.ok(list.some(i => i.title === 'Nội dung chi lớn nhất'));
  assert.ok(!list.some(i => i.title === 'Có khoản chi lớn'));
});

test('buildInsights — chênh lệch Anh/Em >=30%', () => {
  const list = buildInsights(summary({
    topNotes: [],
    byWeek: [{ week: 1, total: 1000000, count: 10 }],
    max: 100000,
    previous: null
  }));
  const hit = list.find(i => i.title === 'Chênh lệch người chi');
  assert.ok(hit);
  assert.match(hit.text, /lệch/);
});

test('buildInsights — tháng hiện tại có gợi ý nhịp chi', () => {
  const list = buildInsights(summary({
    topNotes: [],
    byWeek: [{ week: 1, total: 1000000, count: 10 }],
    max: 100000,
    previous: null,
    byPayer: null
  }), { todayVN: '8/12/2026', nowMonth: '2026-12' });
  const hit = list.find(i => i.title === 'Nhịp chi tháng này');
  assert.ok(hit);
  assert.match(hit.text, /8 ngày/);
  assert.match(hit.text, /\/ngày/);
});

test('buildInsights — tối đa 5 gợi ý, cảnh báo xếp trước', () => {
  const list = buildInsights(summary(), { todayVN: '8/12/2026', nowMonth: '2026-12' });
  assert.ok(list.length <= MAX_INSIGHTS);
  assert.strictEqual(list[0].level, 'warn');
});

test('shortNote — gộp khoảng trắng và cắt 80 ký tự', () => {
  assert.strictEqual(shortNote('  a\n\n b  '), 'a b');
  assert.strictEqual(shortNote('x'.repeat(100)).length, 80);
  assert.strictEqual(shortNote(null), '');
});
