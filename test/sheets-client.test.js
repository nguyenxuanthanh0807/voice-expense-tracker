// =====================================================
// TEST SHEETS-CLIENT — credentials, cache metadata, chọn tab, dropdown
// Dùng client giả tại chỗ (không gọi Google, không cần credentials thật).
// =====================================================
'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
require('../test-support/env');

const CLIENT_PATH = require.resolve('../src/sheets-client');

function freshClient(env = {}) {
  delete require.cache[CLIENT_PATH];
  process.env.GOOGLE_SERVICE_ACCOUNT_JSON = env.json || '';
  process.env.GOOGLE_APPLICATION_CREDENTIALS = env.file || 'khong-ton-tai.json';
  return require('../src/sheets-client');
}

function metaStub(sheetsData) {
  const calls = [];
  const sheets = {
    spreadsheets: {
      get: async (args) => {
        calls.push(args);
        return { data: { sheets: sheetsData } };
      }
    }
  };
  return { calls, sheets };
}

const VISIBLE = {
  properties: { sheetId: 1, title: 'Hiện', index: 0, hidden: false, gridProperties: { rowCount: 100 } },
  tables: [], protectedRanges: []
};
const HIDDEN = {
  properties: { sheetId: 2, title: 'Ẩn', index: 1, hidden: true, gridProperties: { rowCount: 100 } },
  tables: [], protectedRanges: []
};

test('loadServiceAccount — thiếu credentials trả null, getSheetsClient báo lỗi rõ', () => {
  const mod = freshClient({ json: '', file: 'khong-ton-tai.json' });
  assert.strictEqual(mod.loadServiceAccount(), null);
  assert.strictEqual(mod.getServiceAccountEmail(), null);
  assert.throws(() => mod.getSheetsClient(), /Chưa cấu hình Service Account/);
});

test('loadServiceAccount — JSON env hỏng báo lỗi, email trả null', () => {
  const mod = freshClient({ json: '{khong-phai-json' });
  assert.throws(() => mod.loadServiceAccount(), /không phải JSON hợp lệ/);
  assert.strictEqual(mod.getServiceAccountEmail(), null);
});

test('getSheetsClient — dùng JWT trực tiếp, không cảnh báo deprecated credentials', () => {
  const json = JSON.stringify({
    client_email: 'svc@test.local',
    private_key: '-----BEGIN PRIVATE KEY-----\nMIIBVQIBADANBgkqhkiG9w0BAQEFAASCAT8wggE7AgEAAkEA\n-----END PRIVATE KEY-----\n'
  });
  const mod = freshClient({ json });
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));
  try {
    const client = mod.getSheetsClient();
    assert.ok(client && client.spreadsheets);
  } finally {
    console.warn = origWarn;
  }
  assert.ok(!warnings.some(w => /deprecated/i.test(w)), warnings.join('\n'));
});

test('loadServiceAccount — đọc từ JSON env và từ file', () => {
  const envMod = freshClient({ json: JSON.stringify({ client_email: 'svc@test.local' }) });
  assert.strictEqual(envMod.getServiceAccountEmail(), 'svc@test.local');

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vet-sa-'));
  const file = path.join(dir, 'credentials.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ client_email: 'file@test.local' }));
    const fileMod = freshClient({ json: '', file });
    assert.strictEqual(fileMod.getServiceAccountEmail(), 'file@test.local');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('getSpreadsheetMeta — cache 10 giây, fresh và invalidateMetaCache', async () => {
  const mod = freshClient();
  const { calls, sheets } = metaStub([VISIBLE, HIDDEN]);
  mod.invalidateMetaCache();

  const a = await mod.getSpreadsheetMeta(sheets);
  const b = await mod.getSpreadsheetMeta(sheets);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(a, b);
  assert.strictEqual(a.length, 2);
  assert.strictEqual(a[1].hidden, true);

  await mod.getSpreadsheetMeta(sheets, { fresh: true });
  assert.strictEqual(calls.length, 2);

  mod.invalidateMetaCache();
  await mod.getSpreadsheetMeta(sheets);
  assert.strictEqual(calls.length, 3);
});

test('listSheets — bỏ tab đang ẩn', async () => {
  const mod = freshClient();
  const { sheets } = metaStub([VISIBLE, HIDDEN]);
  mod.invalidateMetaCache();

  const list = await mod.listSheets(sheets);
  assert.deepStrictEqual(list, [{ sheetId: 1, title: 'Hiện', index: 0 }]);
});

test('resolveSheetTitle — tìm theo gid, gid lạ lấy tab hiện đầu tiên, không có tab thì lỗi', async () => {
  const mod = freshClient();
  const { sheets } = metaStub([VISIBLE, HIDDEN]);
  mod.invalidateMetaCache();
  assert.strictEqual(await mod.resolveSheetTitle(sheets, 1), 'Hiện');
  assert.strictEqual(await mod.resolveSheetTitle(sheets, 999), 'Hiện');

  const allHidden = metaStub([HIDDEN]);
  mod.invalidateMetaCache();
  await assert.rejects(() => mod.resolveSheetTitle(allHidden.sheets, 2),
    /Không tìm thấy sheet nào/);
});

test('readColumnOptions — đọc dropdown ONE_OF_LIST và cache 60 giây', async () => {
  const mod = freshClient();
  let calls = 0;
  const sheets = {
    spreadsheets: {
      get: async () => {
        calls++;
        return {
          data: {
            sheets: [{
              data: [{
                rowData: [{
                  values: [{
                    dataValidation: {
                      condition: {
                        type: 'ONE_OF_LIST',
                        values: [
                          { userEnteredValue: ' Ăn uống ' },
                          { userEnteredValue: 'Di chuyển' },
                          { userEnteredValue: '' }
                        ]
                      }
                    }
                  }]
                }]
              }]
            }]
          }
        };
      }
    }
  };

  const a = await mod.readColumnOptions(sheets, 'Tab A', 4);
  const b = await mod.readColumnOptions(sheets, 'Tab A', 4);
  assert.deepStrictEqual(a, ['Ăn uống', 'Di chuyển']);
  assert.strictEqual(b, a);
  assert.strictEqual(calls, 1);
});

test('readColumnOptions — lỗi hoặc không có dropdown thì trả []', async () => {
  const mod = freshClient();
  const broken = {
    spreadsheets: { get: async () => { throw new Error('down'); } }
  };
  assert.deepStrictEqual(await mod.readColumnOptions(broken, 'Tab Lỗi', 4), []);

  const noDropdown = {
    spreadsheets: {
      get: async () => ({
        data: { sheets: [{ data: [{ rowData: [{ values: [{ dataValidation: { condition: { type: 'TEXT_EQ' } } }] }] }] }] }
      })
    }
  };
  assert.deepStrictEqual(await mod.readColumnOptions(noDropdown, 'Tab Không Dropdown', 4), []);
});
