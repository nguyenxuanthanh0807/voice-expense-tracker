// =====================================================
// TEST UI-SUBMIT — chọn tuần tay lệch ngày chỉ nhắc, không chặn ghi
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const uiSubmitCode = fs.readFileSync(
  path.join(__dirname, '..', 'public', 'js', 'ui-submit.js'), 'utf8'
);

function makeEl(value, extra) {
  return Object.assign({ value: value == null ? '' : value, disabled: false, textContent: '' }, extra || {});
}

test('submitToSheet — chọn Tuần 02 cho ngày 5/12: không hỏi confirm, vẫn ghi đúng Tuần 02 và nhắc lệch tuần', async () => {
  const tableSelect = {
    value: 'w2',
    options: [
      { value: 'w1', textContent: 'Tuần 01', dataset: { kind: 'expense', week: '1' } },
      { value: 'w2', textContent: 'Tuần 02', dataset: { kind: 'expense', week: '2' } }
    ],
    get selectedIndex() { return this.options.findIndex(o => o.value === this.value); }
  };
  const els = {
    submitBtn: makeEl(''),
    tableSelect,
    sheetSelect: makeEl('gid-1'),
    pDate: makeEl('5/12/2026'),
    pNote: makeEl('Cà phê'),
    pCategory: null,
    pGroup: null,
    pPayer: makeEl('em'),
    pAmount: makeEl('25000')
  };
  const toasts = [];
  const timers = [];
  const confirmCalls = [];
  const requests = [];
  const win = {
    TABLE_PICKED: true,
    PAGE_TABLE_KEY: 'w2',
    CURRENT_TABLE_KEY: 'w2',
    confirm(msg) { confirmCalls.push(msg); return false; }
  };
  const sandbox = {
    console,
    JSON,
    Date,
    Math,
    Promise,
    AbortController,
    navigator: { onLine: true },
    document: { getElementById: id => els[id] || null },
    window: win,
    location: { reload() {} },
    parsedData: { type: 'expense' },
    showToast(msg, kind) { toasts.push({ msg, kind }); },
    handleUnauthorized() { return false; },
    isValidDateInput() { return true; },
    withTimeVN(s) { return s + ' 10:00'; },
    pickedWeekMismatch() {
      return { week: 2, dateWeek: 1, day: '5/12/2026', label: 'Tuần 02 · 30/11-06/12' };
    },
    pickTypeForSubmit() { return 'expense'; },
    clearTablePicked() {},
    appendHistoryRow() { return true; },
    showUndo() {},
    resetParsedPanel() {},
    saveCurrentDraft() {},
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; },
    clearTimeout() {},
    async fetch(url, opts) {
      requests.push(JSON.parse(opts.body));
      return {
        status: 200,
        ok: true,
        async json() {
          return { success: true, label: 'Tuần 02', insertedRow: 9, tableKey: 'w2' };
        }
      };
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(uiSubmitCode, sandbox);

  await sandbox.submitToSheet();
  timers.forEach(t => t.fn());

  assert.strictEqual(confirmCalls.length, 0);
  assert.strictEqual(requests.length, 1);
  assert.strictEqual(requests[0].tableManual, true);
  assert.strictEqual(requests[0].tableKey, 'w2');
  assert.ok(toasts.some(t => /Đã ghi/.test(t.msg) && /Tuần 02/.test(t.msg)));
  assert.ok(toasts.some(t => /thuộc Tuần 01/.test(t.msg)));
});
