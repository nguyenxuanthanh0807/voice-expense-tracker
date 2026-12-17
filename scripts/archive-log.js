#!/usr/bin/env node
// =====================================================
// ARCHIVE LOG — copy dòng NHẬT KÝ cũ sang tab ẩn "NHẬT KÝ LƯU TRỮ"
// rồi xoá GIÁ TRỊ ô (KHÔNG xoá dòng).
//
// Xem trước:  npm run archive:log -- --keep 1000
// Thực hiện:  npm run archive:log -- --keep 1000 --yes
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID, LOG_SHEET } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, invalidateMetaCache
} = require('../src/sheets-client');
const { normalizeCell } = require('../src/tables');
const { planLogArchive } = require('../src/log-archive');

const ARCHIVE_TITLE = 'NHẬT KÝ LƯU TRỮ';
const LOG_HEADERS = [
  'Thời gian', 'Email', 'Tên', 'Hành động', 'Tab', 'Bảng', 'Dòng',
  'Ngày ghi', 'Nội dung', 'Số tiền', 'Chi tiết'
];

const APPLY = process.argv.includes('--yes');
function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : fallback;
}
const quote = t => `'${String(t).replace(/'/g, "''")}'`;

async function ensureArchiveSheet(sheets, meta) {
  const found = meta.find(m => normalizeCell(m.title) === normalizeCell(ARCHIVE_TITLE));
  if (found) return found;
  const res = await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        addSheet: { properties: { title: ARCHIVE_TITLE, hidden: true } }
      }]
    }
  });
  const sheetId = res.data.replies?.[0]?.addSheet?.properties?.sheetId ?? null;
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quote(ARCHIVE_TITLE)}!A1:K1`,
    valueInputOption: 'RAW',
    requestBody: { values: [LOG_HEADERS] }
  });
  invalidateMetaCache();
  return { title: ARCHIVE_TITLE, sheetId };
}

(async () => {
  const keep = Math.max(1, Number(arg('keep', '1000')) || 1000);
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const log = meta.find(m => normalizeCell(m.title) === normalizeCell(LOG_SHEET));
  if (!log) {
    console.log(`\nKhông có tab "${LOG_SHEET}" — không cần archive.\n`);
    return;
  }
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quote(log.title)}!A2:K`
  });
  const plan = planLogArchive(res.data.values || [], keep);
  if (plan.count === 0) {
    console.log(`\n✓ NHẬT KÝ không quá ${keep} dòng — chưa cần archive.\n`);
    return;
  }
  console.log(`\nNHẬT KÝ: sẽ archive ${plan.count} dòng cũ, giữ lại ${plan.keepRows.length} dòng mới nhất.`);
  console.log(`   Range sẽ xoá giá trị: ${plan.clearRanges.join(', ')}`);
  console.log(`   Tab lưu trữ: ${ARCHIVE_TITLE} (ẩn)`);
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để copy sang tab lưu trữ và xoá giá trị dòng cũ.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }

  const archive = await ensureArchiveSheet(sheets, meta);
  if (archive.sheetId != null) {
    const rows = plan.archiveRows.map(r => ({
      values: (r || []).map(v => ({ userEnteredValue: { stringValue: String(v == null ? '' : v) } }))
    }));
    // Chia lô nhỏ tránh request quá lớn
    for (let i = 0; i < rows.length; i += 200) {
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: [{ appendCells: { sheetId: archive.sheetId, fields: 'userEnteredValue', rows: rows.slice(i, i + 200) } }]
        }
      });
    }
  } else {
    throw new Error('Không lấy được sheetId tab lưu trữ.');
  }

  await sheets.spreadsheets.values.batchClear({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { ranges: plan.clearRanges.map(r => `${quote(log.title)}!${r}`) }
  });
  console.log(`\n✅ Đã archive ${plan.count} dòng sang "${ARCHIVE_TITLE}" và xoá giá trị dòng cũ (không xoá dòng).\n`);
})().catch(e => {
  console.error('\n❌ Lỗi archive NHẬT KÝ:', e.message, '\n');
  process.exit(1);
});
