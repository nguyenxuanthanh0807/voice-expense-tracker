// =====================================================
// FAKE-FAULTS — chèn lỗi / sự kiện vào Google Sheets giả (chỉ dùng cho test)
//
// Dùng:
//   const faults = require('../test-support/fake-faults');
//   faults.failNext('batchUpdate', new Error('lỗi'), { match: args => ... });
//   faults.onNext('values.get', async (args, orig) => { ...; return orig(args); });
//   faults.reset();   // gọi sau mỗi test
// =====================================================
'use strict';

const fake = require('./fake-sheets');
const client = fake.client;

const orig = {
  batchUpdate: client.spreadsheets.batchUpdate,
  valuesGet: client.spreadsheets.values.get,
  valuesBatchUpdate: client.spreadsheets.values.batchUpdate,
  valuesUpdate: client.spreadsheets.values.update
};

let faults = [];

/** Lần gọi khớp `match` kế tiếp sẽ ném `err` (sau `skip` lần khớp bị bỏ qua) */
function failNext(op, err, opts = {}) {
  faults.push({ op, err, match: opts.match || null, skip: opts.skip || 0 });
}

/** Lần gọi khớp `match` kế tiếp chạy `fn(args, origFn)` thay vì gọi thẳng */
function onNext(op, fn, opts = {}) {
  faults.push({ op, fn, match: opts.match || null, skip: opts.skip || 0 });
}

function reset() {
  faults = [];
}

async function call(op, origFn, args) {
  const idx = faults.findIndex(f => f.op === op && (!f.match || f.match(args)));
  if (idx >= 0) {
    const f = faults[idx];
    if (f.skip > 0) {
      f.skip--;
    } else {
      faults.splice(idx, 1);
      if (f.err) throw f.err;
      if (f.fn) return f.fn(args, origFn);
    }
  }
  return origFn(args);
}

client.spreadsheets.batchUpdate = args => call('batchUpdate', orig.batchUpdate, args);
client.spreadsheets.values.get = args => call('values.get', orig.valuesGet, args);
client.spreadsheets.values.batchUpdate = args => call('values.batchUpdate', orig.valuesBatchUpdate, args);
client.spreadsheets.values.update = args => call('values.update', orig.valuesUpdate, args);

module.exports = { failNext, onNext, reset };
