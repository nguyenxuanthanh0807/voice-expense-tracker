const test = require('node:test');
const assert = require('node:assert');
const { isRetryable, withRetry, wrapSheetsClient } = require('../src/retry');

const httpErr = (status) => Object.assign(new Error('HTTP ' + status), { code: status });

test('isRetryable — lỗi tạm thời thì thử lại, lỗi logic thì không', () => {
  assert.ok(isRetryable(httpErr(429)));
  assert.ok(isRetryable(httpErr(503)));
  assert.ok(isRetryable(Object.assign(new Error('x'), { code: 'ECONNRESET' })));
  assert.ok(isRetryable(new Error('Rate limit exceeded')));
  assert.ok(!isRetryable(httpErr(400)));
  assert.ok(!isRetryable(httpErr(404)));
  assert.ok(!isRetryable(new Error('Invalid range')));
  assert.ok(!isRetryable(null));
});

test('withRetry — thử lại rồi thành công', async () => {
  let n = 0;
  const r = await withRetry(async () => {
    n++;
    if (n < 3) throw httpErr(503);
    return 'ok';
  }, { baseDelayMs: 1 });
  assert.strictEqual(r, 'ok');
  assert.strictEqual(n, 3);
});

test('withRetry — lỗi không thử lại được thì ném ngay', async () => {
  let n = 0;
  await assert.rejects(withRetry(async () => {
    n++;
    throw httpErr(400);
  }, { baseDelayMs: 1 }));
  assert.strictEqual(n, 1);
});

test('withRetry — hết số lần thì ném lỗi cuối', async () => {
  let n = 0;
  await assert.rejects(withRetry(async () => {
    n++;
    throw httpErr(503);
  }, { attempts: 3, baseDelayMs: 1 }));
  assert.strictEqual(n, 3);
});

test('wrapSheetsClient — insertDimension KHÔNG retry (tránh chèn 2 dòng)', async () => {
  let calls = 0;
  const fake = {
    spreadsheets: {
      batchUpdate: async () => { calls++; throw httpErr(503); }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await assert.rejects(wrapped.spreadsheets.batchUpdate({
    requestBody: { requests: [{ insertDimension: { range: {} } }] }
  }));
  assert.strictEqual(calls, 1);
});

test('wrapSheetsClient — duplicateSheet KHÔNG retry (tránh tạo 2 bản backup)', async () => {
  let calls = 0;
  const fake = {
    spreadsheets: {
      batchUpdate: async () => { calls++; throw httpErr(503); }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await assert.rejects(wrapped.spreadsheets.batchUpdate({
    requestBody: { requests: [{ duplicateSheet: { sourceSheetId: 1 } }] }
  }));
  assert.strictEqual(calls, 1);
});

test('wrapSheetsClient — định dạng (repeatCell) CÓ retry', async () => {
  let calls = 0;
  const fake = {
    spreadsheets: {
      batchUpdate: async () => { calls++; throw httpErr(503); }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await assert.rejects(wrapped.spreadsheets.batchUpdate({
    requestBody: { requests: [{ repeatCell: { range: {} } }] }
  }));
  assert.strictEqual(calls, 3);
});

test('wrapSheetsClient — append KHÔNG retry (tránh nhân đôi dòng)', async () => {
  let calls = 0;
  const fake = {
    spreadsheets: {
      values: { append: async () => { calls++; throw httpErr(503); } }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await assert.rejects(wrapped.spreadsheets.values.append({}));
  assert.strictEqual(calls, 1);
});
