const test = require('node:test');
const assert = require('node:assert');
const { autoSelectTable, selectedTableKind, pickTypeForSubmit,
  updateTargetPreview, weekOfDate, pickedWeekMismatch,
  clearTablePicked } = require('../public/js/ui-table.js');
const { historyInsertBefore } = require('../public/js/ui-history.js');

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
  global.document = {
    getElementById: (id) => elements[id] || null
  };
  global.window = win;
  try {
    fn();
  } finally {
    if (prevDoc === undefined) delete global.document;
    else global.document = prevDoc;
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
}

const SAMPLE_OPTIONS = [
  { value: 'w1', label: 'Tuần 01 · 10 dòng', kind: 'expense' },
  { value: 'w2', label: 'Tuần 02 · 8 dòng', kind: 'expense' },
  { value: 'w3', label: 'Tuần 03 · 3 dòng', kind: 'expense' },
  { value: 'inc', label: 'Thu nhập · 2 dòng', kind: 'income' }
];

test('autoSelectTable — đang chọn Tuần 03 và nói khoản chi thì giữ nguyên Tuần 03', () => {
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'w3');
  const historyTableSelect = makeSelect(SAMPLE_OPTIONS, 'w3');
  const win = { PAGE_TABLE_KEY: 'w3', CURRENT_TABLE_KEY: 'w3' };

  withDom({ tableSelect, historyTableSelect }, win, () => {
    autoSelectTable('expense');
  });

  assert.strictEqual(tableSelect.value, 'w3');
  assert.strictEqual(historyTableSelect.value, 'w3');
  assert.strictEqual(win.CURRENT_TABLE_KEY, 'w3');
});

test('autoSelectTable — đang ở Tuần 03 mà nói thu nhập thì đổi bảng ghi sang Thu nhập, không phá bảng lịch sử', () => {
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'w3');
  const historyTableSelect = makeSelect(SAMPLE_OPTIONS, 'w3');
  const win = { PAGE_TABLE_KEY: 'w3', CURRENT_TABLE_KEY: 'w3' };

  withDom({ tableSelect, historyTableSelect }, win, () => {
    autoSelectTable('income');
  });

  assert.strictEqual(tableSelect.value, 'inc');
  assert.strictEqual(historyTableSelect.value, 'w3');
  assert.strictEqual(win.CURRENT_TABLE_KEY, 'w3');
});

test('autoSelectTable — nhảy sang Thu nhập rồi nói lại khoản chi thì quay về bảng đang mở (Tuần 03)', () => {
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'w3');
  const win = { PAGE_TABLE_KEY: 'w3', CURRENT_TABLE_KEY: 'w3' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('income');
    assert.strictEqual(tableSelect.value, 'inc');
    autoSelectTable('expense');
    assert.strictEqual(tableSelect.value, 'w3');
  });
});

test('autoSelectTable — đang ở bảng Thu nhập mà nói khoản chi thì chọn bảng chi phí đầu tiên', () => {
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'inc');
  const win = { PAGE_TABLE_KEY: 'inc', CURRENT_TABLE_KEY: 'inc' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense');
  });

  assert.strictEqual(tableSelect.value, 'w1');
});

test('autoSelectTable — tự chuyển bảng tuần theo ngày', () => {
  const opts = [
    { value: 'w1', label: 'Tuần 01 · 28/12-03/01', kind: 'expense', week: 1 },
    { value: 'w2', label: 'Tuần 02 · 04/01-10/01', kind: 'expense', week: 2 },
    { value: 'w5', label: 'Tuần 05 · 25/01-31/01', kind: 'expense', week: 5 }
  ];
  const tableSelect = makeSelect(opts, 'w1');
  const win = { PAGE_TABLE_KEY: 'w1' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense', true, '9/1/2027');
    assert.strictEqual(tableSelect.value, 'w2');
    autoSelectTable('expense', true, '25/1/2027');
    assert.strictEqual(tableSelect.value, 'w5');
  });
});

test('autoSelectTable — khách tự chọn bảng thì KHÔNG tự nhảy tuần theo ngày', () => {
  const opts = [
    { value: 'w3', label: 'Tuần 03 · 14/12-20/12 · 15 dòng', kind: 'expense', week: 3 },
    { value: 'w4', label: 'Tuần 04 · 21/12-27/12 · 0 dòng', kind: 'expense', week: 4 }
  ];
  const tableSelect = makeSelect(opts, 'w4');
  const win = { PAGE_TABLE_KEY: 'w4', TABLE_PICKED: true };

  withDom({ tableSelect }, win, () => {
    // Ngày 15/12 thuộc Tuần 03, nhưng khách đang chọn Tuần 04 → giữ Tuần 04
    autoSelectTable('expense', true, '15/12/2026');
  });

  assert.strictEqual(tableSelect.value, 'w4');
});

test('updateTargetPreview — nhắc nhẹ khi ngày khác tuần đang chọn (vẫn ghi bảng đang chọn)', () => {
  const tableSelect = makeSelect([
    { value: 'w4', label: 'Tuần 04 · 21/12-27/12 · 0 dòng', kind: 'expense', week: 4 }
  ], 'w4');
  const box = { textContent: '' };
  const win = { TABLE_PICKED: true };

  withDom({ tableSelect, writeTarget: box, pDate: { value: '15/12/2026 12:27' } }, win, () => {
    updateTargetPreview();
  });

  assert.match(box.textContent, /Tuần 04/);
  assert.match(box.textContent, /thuộc Tuần 03/);
});

test('updateTargetPreview — không nhắc khi ngày đúng tuần đang chọn', () => {
  const tableSelect = makeSelect([
    { value: 'w4', label: 'Tuần 04 · 21/12-27/12 · 0 dòng', kind: 'expense', week: 4 }
  ], 'w4');
  const box = { textContent: '' };
  const win = { TABLE_PICKED: true };

  withDom({ tableSelect, writeTarget: box, pDate: { value: '22/12/2026 12:27' } }, win, () => {
    updateTargetPreview();
  });

  assert.strictEqual(box.textContent, '📋 Sẽ ghi vào: Tuần 04 · 21/12-27/12 · 0 dòng');
});

test('weekOfDate — ngày thiếu năm lấy năm của tab đang mở', () => {
  const prevWin = global.window;
  try {
    global.window = { SHEET_MONTH: { month: 1, year: 2027 }, SERVER_DATES: { today: '31/12/2026' } };
    // 4/1/2027 là Thứ Hai → Tuần 02 (Tuần 01 = 1-3/1)
    assert.strictEqual(weekOfDate('4/1'), 2);

    global.window = { SERVER_DATES: { today: '31/12/2026' } };
    // Không có SHEET_MONTH → lấy năm hôm nay (2026): 4/1/2026 là CN → Tuần 01
    assert.strictEqual(weekOfDate('4/1'), 1);
  } finally {
    if (prevWin === undefined) delete global.window;
    else global.window = prevWin;
  }
});

test('autoSelectTable — chọn bảng tuần cùng loại khi có nhiều bảng cùng số tuần', () => {
  const opts = [
    { value: 'inc3', label: 'Thu nhập tuần 3', kind: 'income', week: 3 },
    { value: 'w1', label: 'Tuần 01', kind: 'expense', week: 1 },
    { value: 'w3', label: 'Tuần 03', kind: 'expense', week: 3 }
  ];
  const tableSelect = makeSelect(opts, 'w1');
  const win = { PAGE_TABLE_KEY: 'w1' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense', true, '15/12/2026');
  });

  assert.strictEqual(tableSelect.value, 'w3');
});

test('pickedWeekMismatch — chọn Tuần 04 nhưng ngày 16/12 thuộc Tuần 03', () => {
  const tableSelect = makeSelect([
    { value: 'w3', label: 'Tuần 03 · 14/12-20/12 · 3 dòng', kind: 'expense', week: 3 },
    { value: 'w4', label: 'Tuần 04 · 21/12-27/12 · 0 dòng', kind: 'expense', week: 4 }
  ], 'w4');
  const win = { TABLE_PICKED: true };

  withDom({ tableSelect, pDate: { value: '16/12/2026 09:59' } }, win, () => {
    const mm = pickedWeekMismatch();
    assert.ok(mm);
    assert.strictEqual(mm.week, 4);
    assert.strictEqual(mm.dateWeek, 3);
    assert.strictEqual(mm.day, '16/12/2026');
    assert.match(mm.label, /Tuần 04/);
  });
});

test('pickedWeekMismatch — không lệch / không chọn tay thì trả null', () => {
  const tableSelect = makeSelect([
    { value: 'w3', label: 'Tuần 03 · 14/12-20/12 · 3 dòng', kind: 'expense', week: 3 },
    { value: 'w4', label: 'Tuần 04 · 21/12-27/12 · 0 dòng', kind: 'expense', week: 4 }
  ], 'w3');

  withDom({ tableSelect, pDate: { value: '16/12/2026 09:59' } }, { TABLE_PICKED: true }, () => {
    assert.strictEqual(pickedWeekMismatch(), null); // đúng tuần
  });
  withDom({ tableSelect, pDate: { value: '16/12/2026 09:59' } }, {}, () => {
    tableSelect.value = 'w4';
    assert.strictEqual(pickedWeekMismatch(), null); // không chọn tay
  });
});

test('clearTablePicked — tắt TABLE_PICKED sau khi đổi ngày/ghi xong', () => {
  const win = { TABLE_PICKED: true };
  withDom({}, win, () => {
    clearTablePicked();
  });
  assert.strictEqual(win.TABLE_PICKED, false);
});

test('historyInsertBefore — chèn dòng đúng thứ tự dòng như Sheet', () => {
  const rows = [
    { dataset: { row: '4' } },
    { dataset: { row: '6' } }
  ];
  assert.strictEqual(historyInsertBefore(rows, 7), null);     // dòng mới → cuối bảng
  assert.strictEqual(historyInsertBefore(rows, 5), rows[1]);  // chèn trước dòng 6
  assert.strictEqual(historyInsertBefore(rows, 3), rows[0]);  // chèn trước dòng 4
  assert.strictEqual(historyInsertBefore([], 5), null);
  assert.strictEqual(historyInsertBefore(rows, 0), null);
});

test('autoSelectTable — fallback theo tên bảng khi thiếu data-kind', () => {
  const opts = [
    { value: 't1', label: 'Chi phí tuần 1' },
    { value: 't2', label: 'Chi phí tuần 2' },
    { value: 't3', label: 'Thu nhập tháng' }
  ];
  const tableSelect = makeSelect(opts, 't2');
  const win = { PAGE_TABLE_KEY: 't2', CURRENT_TABLE_KEY: 't2' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense');
    assert.strictEqual(tableSelect.value, 't2');
    autoSelectTable('income');
    assert.strictEqual(tableSelect.value, 't3');
  });
});

test('autoSelectTable — câu không nói rõ thu nhập thì GIỮ bảng thu nhập đang mở', () => {
  // Ca thật: "AHA 830k" không có từ khoá thu nhập → type=expense mặc định,
  // nhưng người dùng đang mở bảng thu nhập nên phải ghi vào bảng đó.
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'inc');
  const win = { PAGE_TABLE_KEY: 'inc', CURRENT_TABLE_KEY: 'inc' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('expense', false);
  });

  assert.strictEqual(tableSelect.value, 'inc');
});

test('autoSelectTable — bấm nút Thu nhập (explicit) thì đổi sang bảng thu nhập', () => {
  const tableSelect = makeSelect(SAMPLE_OPTIONS, 'w1');
  const win = { PAGE_TABLE_KEY: 'w1', CURRENT_TABLE_KEY: 'w1' };

  withDom({ tableSelect }, win, () => {
    autoSelectTable('income', true);
  });

  assert.strictEqual(tableSelect.value, 'inc');
});

test('selectedTableKind — đọc đúng kind của option đang chọn', () => {
  const sel = makeSelect(SAMPLE_OPTIONS, 'inc');
  assert.strictEqual(selectedTableKind(sel), 'income');
  sel.value = 'w2';
  assert.strictEqual(selectedTableKind(sel), 'expense');

  const bare = makeSelect([{ value: 'x', label: 'Không rõ loại' }], 'x');
  assert.strictEqual(selectedTableKind(bare), '');
  assert.strictEqual(selectedTableKind(null), '');
});

test('pickTypeForSubmit — gửi loại theo bảng đang chọn (ca "AHA 830k" ở bảng thu nhập)', () => {
  const incomeSel = makeSelect(SAMPLE_OPTIONS, 'inc');
  assert.strictEqual(
    pickTypeForSubmit({ type: 'expense', typeSource: 'default' }, incomeSel),
    'income'
  );

  const weekSel = makeSelect(SAMPLE_OPTIONS, 'w2');
  assert.strictEqual(
    pickTypeForSubmit({ type: 'expense', typeSource: 'default' }, weekSel),
    'expense'
  );
});

test('pickTypeForSubmit — nói rõ thu nhập mà bảng chọn là chi phí thì giữ income (server báo chọn lại)', () => {
  const weekSel = makeSelect(SAMPLE_OPTIONS, 'w2');
  assert.strictEqual(
    pickTypeForSubmit({ type: 'income', typeSource: 'keyword' }, weekSel),
    'income'
  );
});

test('pickTypeForSubmit — không rõ loại bảng thì dùng type của parser', () => {
  const bare = makeSelect([{ value: 'x', label: 'Không rõ loại' }], 'x');
  assert.strictEqual(pickTypeForSubmit({ type: 'income' }, bare), 'income');
  assert.strictEqual(pickTypeForSubmit(null, null), 'expense');
});
