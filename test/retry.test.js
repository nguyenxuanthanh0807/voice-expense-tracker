const test = require('node:test');
const assert = require('node:assert');
const { isRetryable, withRetry, wrapSheetsClient, requestTimeoutMs, withRequestTimeout,
  DEFAULT_REQUEST_TIMEOUT_MS, READ_ATTEMPTS, WRITE_ATTEMPTS } = require('../src/retry');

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
  assert.strictEqual(calls, WRITE_ATTEMPTS);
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

test('requestTimeoutMs — mặc định 8s, đọc env hợp lệ, giá trị rác thì bỏ qua', () => {
  assert.strictEqual(requestTimeoutMs({}), DEFAULT_REQUEST_TIMEOUT_MS);
  assert.strictEqual(requestTimeoutMs({ GOOGLE_TIMEOUT_MS: '12000' }), 12000);
  assert.strictEqual(requestTimeoutMs({ GOOGLE_TIMEOUT_MS: '100' }), DEFAULT_REQUEST_TIMEOUT_MS);
  assert.strictEqual(requestTimeoutMs({ GOOGLE_TIMEOUT_MS: 'abc' }), DEFAULT_REQUEST_TIMEOUT_MS);
});

test('withRequestTimeout — gắn timeout, không đè timeout caller đã đặt', () => {
  assert.strictEqual(withRequestTimeout({ spreadsheetId: 'x' }, 5000).timeout, 5000);
  assert.strictEqual(withRequestTimeout({ spreadsheetId: 'x', timeout: 1234 }, 5000).timeout, 1234);
  assert.strictEqual(withRequestTimeout(null, 5000).timeout, 5000);
});

test('wrapSheetsClient — mọi lời gọi đều có timeout (kể cả lời gọi không retry)', async () => {
  const seen = [];
  const fake = {
    spreadsheets: {
      get: async (p, o) => { seen.push(['get', o.timeout]); return {}; },
      batchUpdate: async (p, o) => { seen.push(['batchUpdate', o.timeout]); return {}; },
      values: {
        get: async (p, o) => { seen.push(['values.get', o.timeout]); return {}; },
        update: async (p, o) => { seen.push(['values.update', o.timeout]); return {}; },
        append: async (p, o) => { seen.push(['values.append', o.timeout]); return {}; }
      }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await wrapped.spreadsheets.get({});
  await wrapped.spreadsheets.values.get({});
  await wrapped.spreadsheets.values.update({});
  await wrapped.spreadsheets.values.append({});
  await wrapped.spreadsheets.batchUpdate({
    requestBody: { requests: [{ insertDimension: { range: {} } }] }
  });

  assert.deepStrictEqual(seen.map(s => s[0]),
    ['get', 'values.get', 'values.update', 'values.append', 'batchUpdate']);
  seen.forEach(([, timeout]) => assert.strictEqual(timeout, DEFAULT_REQUEST_TIMEOUT_MS));
});

test('wrapSheetsClient — đọc thử lại 3 lần, ghi 2 lần', async () => {
  let reads = 0;
  let writes = 0;
  const fake = {
    spreadsheets: {
      values: {
        get: async () => { reads++; throw httpErr(503); },
        update: async () => { writes++; throw httpErr(503); }
      }
    }
  };
  const wrapped = wrapSheetsClient(fake);
  await assert.rejects(wrapped.spreadsheets.values.get({}));
  await assert.rejects(wrapped.spreadsheets.values.update({}));
  assert.strictEqual(reads, READ_ATTEMPTS);
  assert.strictEqual(writes, WRITE_ATTEMPTS);
});
