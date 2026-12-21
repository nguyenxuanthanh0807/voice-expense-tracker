const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const uiCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'ui.js'), 'utf8');
const uiFormCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'ui-form.js'), 'utf8');
const uiSubmitCode = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'ui-submit.js'), 'utf8');

function loadUi() {
  const attrs = {};
  const toast = {
    style: {}, className: '', textContent: '',
    setAttribute(k, v) { attrs[k] = v; },
    getAttribute(k) { return attrs[k]; }
  };
  const sandbox = {
    console,
    document: { getElementById: id => (id === 'toast' ? toast : null) },
    setTimeout: () => 1,
    clearTimeout() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(uiCode, sandbox);
  return { sandbox, toast };
}

test('showToast — lỗi dùng role=alert, thành công dùng role=status', () => {
  const { sandbox, toast } = loadUi();
  sandbox.showToast('Ngày không hợp lệ', 'err');
  assert.strictEqual(toast.getAttribute('role'), 'alert');
  assert.strictEqual(toast.getAttribute('aria-live'), 'assertive');
  sandbox.showToast('Đã ghi', 'ok');
  assert.strictEqual(toast.getAttribute('role'), 'status');
  assert.strictEqual(toast.getAttribute('aria-live'), 'polite');
});

function loadForm(win) {
  const calls = [];
  const els = {
    parsedResult: { style: {}, scrollIntoView(opts) { calls.push(opts); } },
    submitBtn: { style: {} },
    retryBtn: { style: {} },
    cancelBtn: { style: {} }
  };
  const sandbox = {
    console, Intl, Date,
    document: { getElementById: id => els[id] || null, addEventListener() {} },
    window: win,
    saveCurrentDraft() {}
  };
  vm.createContext(sandbox);
  vm.runInContext(uiFormCode, sandbox);
  sandbox.bindDatePreview = () => {};
  sandbox.bindAmountPreview = () => {};
  sandbox.updateTargetPreview = () => {};
  sandbox.updateAmountPreview = () => {};
  return { sandbox, els, calls };
}

test('setFieldError — gắn aria-invalid + hiện/ẩn hint lỗi cạnh ô', () => {
  const attrs = {};
  const input = {
    setAttribute(k, v) { attrs[k] = v; },
    removeAttribute(k) { delete attrs[k]; }
  };
  const err = { textContent: '', hidden: true };
  const sandbox = {
    console,
    document: {
      getElementById: id => ({ pDate: input, pDateError: err }[id] || null)
    }
  };
  vm.createContext(sandbox);
  vm.runInContext(uiSubmitCode, sandbox);
  sandbox.setFieldError('pDate', 'Ngày không hợp lệ');
  assert.strictEqual(attrs['aria-invalid'], 'true');
  assert.strictEqual(err.textContent, 'Ngày không hợp lệ');
  assert.strictEqual(err.hidden, false);
  sandbox.setFieldError('pDate', '');
  assert.strictEqual(attrs['aria-invalid'], undefined);
  assert.strictEqual(err.hidden, true);
});

test('showParsedPanel — cuộn tới khung kết quả, giảm chuyển động khi reduced-motion', () => {
  const reduce = loadForm({ matchMedia: () => ({ matches: true }) });
  reduce.sandbox.showParsedPanel();
  assert.strictEqual(reduce.els.parsedResult.style.display, 'block');
  assert.strictEqual(reduce.calls[0].behavior, 'auto');
  assert.strictEqual(reduce.calls[0].block, 'nearest');

  const normal = loadForm({});
  normal.sandbox.showParsedPanel();
  assert.strictEqual(normal.calls[0].behavior, 'smooth');
  assert.strictEqual(normal.calls[0].block, 'nearest');
});
