const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

// Nạp file Apps Script (docs/apps-script/approve.gs) vào sandbox để test logic
const gsPath = path.join(__dirname, '..', 'docs', 'apps-script', 'approve.gs');
const code = fs.readFileSync(gsPath, 'utf8');
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

const { parseAmountFromText, isEmptyValue } = sandbox;

test('Apps Script — tách số tiền từ ghi chú', () => {
  const cases = [
    ['mì cay', 0],
    ['xăng', 0],
    ['Alo 1234 50k', 50000],
    ['Ngày 03 tháng 12 50.000', 50000],
    ['Bánh 10.000', 10000],
    ['cơm 15k — 15.000 đ', 15000],
    ['Mì cay — 50.000 đ', 50000],
    ['trà sữa 30k', 30000],
    ['1.500.000 đ', 1500000],
    ['2tr5', 2500000],
    ['mua áo 491.000 đ', 491000],
    ['15.000', 15000]
  ];
  for (const [input, expected] of cases) {
    assert.strictEqual(parseAmountFromText(input), expected, `input: ${input}`);
  }
});

test('Apps Script — nhận diện ô trống (kể cả placeholder "xx đ")', () => {
  assert.ok(isEmptyValue(''));
  assert.ok(isEmptyValue(null));
  assert.ok(isEmptyValue(undefined));
  assert.ok(isEmptyValue('xx đ'));
  assert.ok(isEmptyValue('XX'));
  assert.ok(!isEmptyValue(0));
  assert.ok(!isEmptyValue(50000));
  assert.ok(!isEmptyValue('50.000 đ'));
});
