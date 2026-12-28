// =====================================================
// TEST UI-FORM — điền form sau khi parse câu nói
// Tab du lịch (có cột Nhóm) dùng #pCategory làm Nội dung, không có #pNote.
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const Parser = require('../public/js/parser.js');
const { suggestGroup } = require('../public/js/ui-category.js');

const uiFormCode = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'ui-form.js'), 'utf8'
);

function makeEl(extra) {
  const listeners = {};
  return Object.assign({
    value: '',
    dataset: {},
    addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
    dispatch(type) { (listeners[type] || []).forEach(fn => fn()); }
  }, extra || {});
}

/** Chạy renderParsed trong sandbox với DOM giả; trả về các phần tử */
function renderInForm(elements, data) {
  const sandbox = {
    console,
    Intl,
    Date,
    document: {
      getElementById: id => elements[id] || null,
      addEventListener() {}
    },
    window: {},
    suggestGroup,
    autoSelectTable() {},
    saveCurrentDraft() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(uiFormCode, sandbox);
  sandbox.showParsedPanel = () => {};
  sandbox.renderParsed(data);
  return elements;
}

function travelElements() {
  return {
    pDate: makeEl(),
    pCategory: makeEl(),
    pGroup: makeEl({
      options: [
        { value: '' },
        { value: 'Ăn uống' },
        { value: 'Di chuyển' }
      ]
    }),
    pPayer: makeEl(),
    pAmount: makeEl()
  };
}

test('renderParsed — tab du lịch: câu không khớp danh mục vẫn điền Nội dung từ câu nói', () => {
  const els = travelElements();
  renderInForm(els, Parser.parse('Bánh 20.000'));

  assert.strictEqual(els.pCategory.value, 'Bánh 20.000');
  assert.strictEqual(els.pAmount.value, '20000');
});

test('renderParsed — tab du lịch: câu khớp danh mục thì Nội dung lấy danh mục', () => {
  const els = travelElements();
  renderInForm(els, Parser.parse('Cơm tấm 50k'));

  assert.strictEqual(els.pCategory.value, 'Cơm tấm');
  assert.strictEqual(els.pAmount.value, '50000');
  assert.strictEqual(els.pGroup.value, 'Ăn uống');
});

test('renderParsed — tab du lịch: gợi ý Nhóm theo từ khoá câu nói', () => {
  const els = travelElements();
  renderInForm(els, Parser.parse('Đổ xăng 100k'));
  assert.strictEqual(els.pGroup.value, 'Di chuyển');

  const noHit = travelElements();
  renderInForm(noHit, Parser.parse('Bánh 20.000'));
  assert.strictEqual(noHit.pGroup.value, '');
});

test('renderParsed — tab tháng (chỉ có pNote): vẫn điền Nội dung như cũ', () => {
  const els = {
    pDate: makeEl(),
    pPayer: makeEl(),
    pAmount: makeEl(),
    pNote: makeEl()
  };
  renderInForm(els, Parser.parse('Bánh 20.000'));

  assert.strictEqual(els.pNote.value, 'Bánh 20.000');
  assert.strictEqual(els.pAmount.value, '20000');
});

test('renderParsed — tab du lịch: ô người dùng đã sửa tay không bị ghi đè', () => {
  const els = travelElements();
  const sandbox = {
    console,
    Intl,
    Date,
    document: {
      getElementById: id => els[id] || null,
      addEventListener() {}
    },
    window: {},
    autoSelectTable() {},
    saveCurrentDraft() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(uiFormCode, sandbox);
  sandbox.showParsedPanel = () => {};
  // Người dùng gõ tay vào ô Nội dung trước khi parse câu mới
  sandbox.bindDirtyTracking();
  els.pCategory.value = 'Tự nhập';
  els.pCategory.dispatch('input');
  sandbox.renderParsed(Parser.parse('Bánh 20.000'));

  assert.strictEqual(els.pCategory.value, 'Tự nhập');
});

test('bindDatePreview — đã chọn Tuần 04 tay thì đổi ngày vẫn giữ Tuần 04, chỉ nhắc lệch tuần', () => {
  const uiTableCode = fs.readFileSync(
    path.join(__dirname, '..', 'public', 'js', 'ui-table.js'), 'utf8'
  );
  const listeners = {};
  const pDate = {
    value: '16/12/2026 09:00',
    dataset: {},
    addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
    dispatch(type) { (listeners[type] || []).forEach(fn => fn()); }
  };
  const options = [
    { value: 'w3', textContent: 'Tuần 03 · 14/12-20/12', dataset: { kind: 'expense', week: '3' } },
    { value: 'w4', textContent: 'Tuần 04 · 21/12-27/12', dataset: { kind: 'expense', week: '4' } }
  ];
  let tableValue = 'w4';
  const tableSelect = {
    disabled: false,
    options,
    get value() { return tableValue; },
    set value(v) { tableValue = v; },
    get selectedIndex() { return options.findIndex(o => o.value === tableValue); }
  };
  const writeTarget = { textContent: '' };
  const els = { pDate, tableSelect, writeTarget };
  const win = { TABLE_PICKED: true, PAGE_TABLE_KEY: 'w4', CURRENT_TABLE_KEY: 'w4' };
  const sandbox = {
    console,
    Intl,
    Date,
    document: { getElementById: id => els[id] || null, addEventListener() {} },
    window: win,
    saveCurrentDraft() {}
  };
  win.WeekLabels = require('../shared/week.js');
  vm.createContext(sandbox);
  vm.runInContext(uiTableCode, sandbox);
  vm.runInContext(uiFormCode, sandbox);
  sandbox.parsedData = { type: 'expense' };
  sandbox.bindDatePreview();
  pDate.dispatch('change');

  assert.strictEqual(tableSelect.value, 'w4');
  assert.strictEqual(win.TABLE_PICKED, true);
  assert.match(writeTarget.textContent, /Tuần 04/);
  assert.match(writeTarget.textContent, /thuộc Tuần 03/);
});
