const test = require('node:test');
const assert = require('node:assert');

require('../test-support/env');

const { getUsers, invalidateUsersCache, findUser } = require('../src/users');
const { invalidateMetaCache } = require('../src/sheets-client');

const metaOk = (title) => ({
  data: {
    sheets: [{
      properties: { sheetId: 1, title, index: 0, gridProperties: { rowCount: 20 } }
    }]
  }
});

function sheetsWith({ meta, values }) {
  return {
    spreadsheets: {
      get: async () => meta(),
      values: { get: async () => values() }
    }
  };
}

function resetCaches() {
  invalidateUsersCache();
  invalidateMetaCache();
}

test('getUsers — Google lỗi khi chưa từng đọc được thì throw (để giữ phiên)', async () => {
  resetCaches();
  const bad = sheetsWith({
    meta: () => { throw new Error('network down'); },
    values: () => { throw new Error('network down'); }
  });

  await assert.rejects(() => getUsers(bad, { fresh: true }), /network down/);
});

test('getUsers — lỗi tạm thời dùng danh sách tốt gần nhất (không đăng xuất oan)', async () => {
  resetCaches();
  const good = sheetsWith({
    meta: () => metaOk('Người Dùng'),
    values: () => ({
      data: { values: [['em@gmail.com', 'Em', 'editor', 'hoạt động']] }
    })
  });

  const list = await getUsers(good, { fresh: true });
  assert.strictEqual(list.length, 1);
  assert.ok(findUser(list, 'em@gmail.com'));

  const bad = sheetsWith({
    meta: () => { throw new Error('quota exceeded'); },
    values: () => { throw new Error('quota exceeded'); }
  });

  const stale = await getUsers(bad, { fresh: true });
  assert.strictEqual(stale.length, 1, 'vẫn trả danh sách cũ');
  assert.ok(findUser(stale, 'em@gmail.com'), 'user vẫn còn quyền dùng app');
});

test('getUsers — tab thiếu (đọc thành công) thì danh sách rỗng, owner vẫn vào được', async () => {
  resetCaches();
  const sheets = sheetsWith({
    meta: () => metaOk('Tab khác'),
    values: () => ({ data: { values: [] } })
  });

  const list = await getUsers(sheets, { fresh: true });
  assert.deepStrictEqual(list, []);
  assert.ok(findUser(list, 'nguyenthuythanh9999@gmail.com'));
  assert.strictEqual(findUser(list, 'em@gmail.com'), null);
});

test('getUsers — cache dùng lại, fresh bỏ qua cache', async () => {
  resetCaches();
  let calls = 0;
  const sheets = sheetsWith({
    meta: () => metaOk('Người Dùng'),
    values: () => {
      calls++;
      return { data: { values: [['em@gmail.com', 'Em', 'editor', 'hoạt động']] } };
    }
  });

  await getUsers(sheets, { fresh: true });
  await getUsers(sheets);
  assert.strictEqual(calls, 1, 'lần 2 dùng cache');

  await getUsers(sheets, { fresh: true });
  assert.strictEqual(calls, 2, 'fresh đọc lại');
});
