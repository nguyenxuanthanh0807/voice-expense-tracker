const test = require('node:test');
const assert = require('node:assert');

require('../test-support/env');

const {
  getUsers, invalidateUsersCache, findUser, findIncompleteUserRows,
  parseAllowedGids, formatAllowedGids
} = require('../src/users');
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

test('parseAllowedGids/formatAllowedGids — trống = tất cả, "-" = không sổ nào', () => {
  assert.strictEqual(parseAllowedGids(''), null);
  assert.strictEqual(parseAllowedGids('   '), null);
  assert.deepStrictEqual(parseAllowedGids('-'), []);
  assert.deepStrictEqual(parseAllowedGids('123, 456;123'), [123, 456]);
  assert.strictEqual(formatAllowedGids(null), '');
  assert.strictEqual(formatAllowedGids([]), '-');
  assert.strictEqual(formatAllowedGids([456, 123, 123]), '456,123');
});

test('getUsers — đọc cột F "Sổ được xem" vào allowedGids + row; findUser giữ allowedGids', async () => {
  resetCaches();
  const sheets = sheetsWith({
    meta: () => metaOk('Người Dùng'),
    values: () => ({
      data: {
        values: [
          ['ban@gmail.com', 'Bạn', 'member', 'hoạt động', '', '470002712,296881266'],
          ['cu@gmail.com', 'Cũ', 'member', 'hoạt động', '', '']
        ]
      }
    })
  });
  const list = await getUsers(sheets, { fresh: true });
  assert.deepStrictEqual(list[0].allowedGids, [470002712, 296881266]);
  assert.strictEqual(list[0].row, 2);
  assert.strictEqual(list[1].allowedGids, null);
  const u = findUser(list, 'ban@gmail.com');
  assert.deepStrictEqual(u.allowedGids, [470002712, 296881266]);
  assert.strictEqual(findUser(list, 'cu@gmail.com').allowedGids, null);
  const { OWNER_EMAILS } = require('../src/config');
  assert.strictEqual(findUser(list, OWNER_EMAILS[0]).allowedGids, null);
});

test('findIncompleteUserRows — dòng thiếu Vai trò / Trạng thái', () => {
  const rows = [
    ['a@gmail.com', 'A', 'owner', 'hoạt động'],
    ['b@gmail.com', 'B', '', ''],
    ['c@gmail.com', 'C', 'member', ''],
    ['', '', '', ''],
    ['d@gmail.com', 'D', 'editor', 'tạm dừng']
  ];
  assert.deepStrictEqual(findIncompleteUserRows(rows), [
    { row: 3, missingRole: true, missingStatus: true },
    { row: 4, missingRole: false, missingStatus: true }
  ]);
  assert.deepStrictEqual(findIncompleteUserRows(null), []);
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
