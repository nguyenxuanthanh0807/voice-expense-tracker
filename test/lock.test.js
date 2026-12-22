const test = require('node:test');
const assert = require('node:assert');
const { withLock, pendingKeys } = require('../src/lock');

const gate = () => {
  let open;
  const promise = new Promise(r => { open = r; });
  return { promise, open };
};

test('withLock — cùng khoá thì chạy tuần tự', async () => {
  const order = [];
  const g = gate();
  const a = withLock('k1', async () => {
    order.push('a-start');
    await g.promise;
    order.push('a-end');
  });
  const b = withLock('k1', async () => {
    order.push('b-start');
    order.push('b-end');
  });
  await Promise.resolve();
  assert.deepStrictEqual(order, ['a-start']);
  g.open();
  await Promise.all([a, b]);
  assert.deepStrictEqual(order, ['a-start', 'a-end', 'b-start', 'b-end']);
});

test('withLock — khoá khác nhau chạy song song', async () => {
  const order = [];
  const ga = gate();
  const gb = gate();
  const a = withLock('k2', async () => {
    order.push('a-start');
    await ga.promise;
    order.push('a-end');
  });
  const b = withLock('k3', async () => {
    order.push('b-start');
    await gb.promise;
    order.push('b-end');
  });
  await Promise.resolve();
  assert.deepStrictEqual(order, ['a-start', 'b-start']);
  gb.open();
  await b;
  assert.deepStrictEqual(order, ['a-start', 'b-start', 'b-end']);
  ga.open();
  await a;
  assert.deepStrictEqual(order, ['a-start', 'b-start', 'b-end', 'a-end']);
});

test('withLock — lỗi vẫn nổi lên và không chặn việc sau', async () => {
  const bad = withLock('k4', async () => { throw new Error('boom'); });
  await assert.rejects(bad, /boom/);
  const ok = await withLock('k4', async () => 'ok');
  assert.strictEqual(ok, 'ok');
});

test('withLock — dọn khoá khi xong', async () => {
  await withLock('k5', async () => 1);
  await Promise.resolve(); // nhường 1 microtask cho tail.then xoá khoá
  assert.strictEqual(pendingKeys(), 0);
});
