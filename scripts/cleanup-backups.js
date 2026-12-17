#!/usr/bin/env node
// =====================================================
// CLEANUP BACKUPS — giữ N tab backup mới nhất, xoá tab cũ hơn
//
// Xem trước:  npm run cleanup:backups -- --keep 5
// Thực hiện:  npm run cleanup:backups -- --keep 5 --yes
// Lưu ý: chỉ xoá tab có tên bắt đầu "TỔNG KẾT BACKUP ..." (app chỉ đọc),
// KHÔNG xoá tab dữ liệu/tháng. Chạy `npm run backup:all` trước khi --yes.
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('../src/sheets-client');
const { selectOldBackups } = require('../src/backup-cleanup');

const APPLY = process.argv.includes('--yes');
function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : fallback;
}

(async () => {
  const keep = Math.max(0, Number(arg('keep', '5')) || 0);
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const old = selectOldBackups(meta, keep);
  if (old.length === 0) {
    console.log(`\n✓ Không có tab backup cũ hơn ${keep} bản gần nhất.\n`);
    return;
  }
  console.log(`\nCó ${old.length} tab backup cũ hơn ${keep} bản gần nhất:`);
  old.forEach(s => console.log(`   - ${s.title} (gid ${s.sheetId})`));
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để xoá các tab backup trên.');
    console.log('Nên chạy `npm run backup:all` trước khi xoá.\n');
    return;
  }
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: old.map(s => ({ deleteSheet: { sheetId: s.sheetId } }))
    }
  });
  invalidateMetaCache();
  console.log(`\n✅ Đã xoá ${old.length} tab backup cũ. Các tab dữ liệu/tháng không bị đụng.\n`);
})().catch(e => {
  console.error('\n❌ Lỗi dọn backup:', e.message, '\n');
  process.exit(1);
});
