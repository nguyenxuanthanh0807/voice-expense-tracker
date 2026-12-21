// =====================================================
// TEST UI-TABLE — biên tuần/tháng: 28/12 thuộc tháng 1 tuần 1
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { autoSelectTable, weekOfDate } = require('../public/js/ui-table.js');

function makeSelect(items, initialValue) {
  const options = items.map(it => ({
    value: it.value,
    textContent: it.label,
    dataset: { kind: it.kind || '', week: it.week || 0 }
  }));
  let value = initialValue != null ? initialValue : (options[0] ? options[0].value : '');
  return {
    disabled: false,
    options,
    get value() { return value; },
    set value(v) { value = v; },
    get selectedIndex() {
      return options.findIndex(o => o.value === value);
    }
  };
}

function withDom(elements, win, fn) {
  const prevDoc = global.document;
  const prevWin = global.window;
  global.document = { getElementById: id => elements[id] || null };
  global.window = win;
  try { fn(); } finally {
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
}

test('weekOfDate — tab tháng 1: 28/12 → tuần 1; ngày 27/12 thuộc tháng 12 trả 0', () => {
  const prevWin = global.window;
  try {
    global.window = {
      SHEET_MONTH: { month: 1, year: 2027 },
      SERVER_DATES: { today: '28/12/2026' }
    };
    assert.strictEqual(weekOfDate('28/12'), 1);
    assert.strictEqual(weekOfDate('28/12/2026'), 1);
    assert.strictEqual(weekOfDate('31/12/2026'), 1);
    assert.strictEqual(weekOfDate('3/1/2027'), 1);
    assert.strictEqual(weekOfDate('4/1/2027'), 2);
    assert.strictEqual(weekOfDate('27/12/2026'), 0);
  } finally {
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
});

test('autoSelectTable — tab tháng 1: ngày 28/12 chọn Tuần 01 (không nhảy sang tuần 5)', () => {
  const opts = [
    { value: 'w1', label: 'Tuần 01 · 28/12-03/01', kind: 'expense', week: 1 },
    { value: 'w5', label: 'Tuần 05 · 25/01-31/01', kind: 'expense', week: 5 }
  ];
  const tableSelect = makeSelect(opts, 'w5');
  const win = {
    PAGE_TABLE_KEY: 'w5',
    SHEET_MONTH: { month: 1, year: 2027 },
    SERVER_DATES: { today: '28/12/2026' }
  };
  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense', true, '28/12/2026');
    assert.strictEqual(tableSelect.value, 'w1');
  });
});
