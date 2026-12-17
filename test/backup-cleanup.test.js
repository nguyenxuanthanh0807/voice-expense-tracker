// =====================================================
// TEST BACKUP-CLEANUP — chọn tab backup cũ
// =====================================================
'use strict';

const { test } = require('node:test');
const assert = require('node:assert');
const { isBackupTitle, selectOldBackups } = require('../src/backup-cleanup');

test('isBackupTitle — chỉ nhận tab TỔNG KẾT BACKUP', () => {
  assert.strictEqual(isBackupTitle('TỔNG KẾT BACKUP THÁNG 12 2026-12-17-1126'), true);
  assert.strictEqual(isBackupTitle('TỔNG KẾT'), false);
  assert.strictEqual(isBackupTitle('THÁNG 12'), false);
});

test('selectOldBackups — giữ N bản mới nhất theo timestamp', () => {
  const sheets = [
    { title: 'TỔNG KẾT BACKUP THÁNG 12 2026-12-17-1126', sheetId: 1 },
    { title: 'TỔNG KẾT BACKUP THÁNG 12 2026-12-15-1321', sheetId: 2 },
    { title: 'TỔNG KẾT BACKUP THÁNG 12 2026-12-17-1129', sheetId: 3 },
    { title: 'THÁNG 12', sheetId: 4 }
  ];
  const old = selectOldBackups(sheets, 2);
  assert.deepStrictEqual(old.map(x => x.sheetId), [2]);
  assert.deepStrictEqual(selectOldBackups(sheets, 5), []);
});
