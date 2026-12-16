const test = require('node:test');
const assert = require('node:assert');
const { pickedWeekMismatch } = require('../public/js/ui-table.js');

function makeSelect(items, initialValue) {
  const options = items.map(it => ({
    value: it.value,
    textContent: it.label,
    dataset: { kind: it.kind || '', week: it.week || 0 }
  }));
  return {
    options,
    get selectedIndex() { return options.findIndex(o => o.value === initialValue); }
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

test('pickedWeekMismatch — ngày sang tháng/năm mới vẫn cảnh báo đúng tuần', () => {
  const tableSelect = makeSelect([
    { value: 'w5', label: 'Tuần 05 · 28/12-03/01 · 3 dòng', kind: 'expense', week: 5 }
  ], 'w5');
  withDom({ tableSelect, pDate: { value: '1/1/2027 08:00' } }, { TABLE_PICKED: true }, () => {
    const mm = pickedWeekMismatch();
    assert.ok(mm);
    assert.strictEqual(mm.week, 5);
    assert.strictEqual(mm.dateWeek, 1);
    assert.strictEqual(mm.day, '1/1/2027');
  });
});

test('pickedWeekMismatch — tháng 6 tuần (5/2027): 31/5 khớp Tuần 06, 1/6 lệch', () => {
  const tableSelect = makeSelect([
    { value: 'w6', label: 'Tuần 06 · 31/05-06/06 · 0 dòng', kind: 'expense', week: 6 }
  ], 'w6');
  withDom({ tableSelect, pDate: { value: '31/5/2027 09:00' } }, { TABLE_PICKED: true }, () => {
    assert.strictEqual(pickedWeekMismatch(), null);
  });
  withDom({ tableSelect, pDate: { value: '1/6/2027 09:00' } }, { TABLE_PICKED: true }, () => {
    const mm = pickedWeekMismatch();
    assert.ok(mm);
    assert.strictEqual(mm.dateWeek, 1);
  });
});
