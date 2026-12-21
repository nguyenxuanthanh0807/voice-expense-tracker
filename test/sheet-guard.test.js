const test = require('node:test');
const assert = require('node:assert');
const { pathToFileURL } = require('node:url');
const path = require('node:path');

const PLUGIN_URL = pathToFileURL(path.join(__dirname, '..', '.opencode', 'plugins', 'sheet-guard.js')).href;

test('sheet-guard — nhận diện lệnh có thể ghi Sheet, bỏ qua lệnh đọc/backup', async () => {
  const { isSheetWrite } = await import(PLUGIN_URL);
  assert.strictEqual(isSheetWrite('npm run check:all'), false);
  assert.strictEqual(isSheetWrite('git status'), false);
  assert.strictEqual(isSheetWrite('npm run backup:tab -- --sheet "THÁNG 12" --yes'), false);
  assert.strictEqual(isSheetWrite('npm run fix:goals --yes'), true);
  assert.strictEqual(isSheetWrite('node scripts/clean-sheet-data.js --yes'), true);
  assert.strictEqual(isSheetWrite('npm run e2e -- --yes'), true);
  assert.strictEqual(isSheetWrite('npm run check -- --yes'), true);
});
