#!/usr/bin/env node
// =====================================================
// PROTECT RANGES — đặt vùng bảo vệ cho cột công thức / dòng tiêu đề / dòng tổng
//
// Xem trước:  npm run protect:ranges -- --sheet "THÁNG 1-2027"
// Thực hiện:  npm run protect:ranges -- --sheet "THÁNG 1-2027" --yes
// Tất cả tab: npm run protect:ranges -- --all            (xem trước)
//             npm run protect:ranges -- --all --yes
// Gỡ vùng VET-AUTO: npm run protect:ranges -- --sheet "..." --remove --yes
// Chế độ cảnh báo: thêm --warning-only
//
// Mặc định KHÔNG cho phép chạy trên tab THÁNG 12 (dữ liệu thật đang tạm khoá).
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID } = require('../src/config');
const {
  getSheetsClient, invalidateMetaCache
} = require('../src/sheets-client');
const { normalizeCell } = require('../src/tables');
const { foldVN } = require('../src/month-tab');
const { isBackupSheet } = require('../src/sheet-tabs');
const { getPlan, applyPlan, mergeEditors } = require('../src/protect-apply');

const APPLY = process.argv.includes('--yes');
const REMOVE = process.argv.includes('--remove');
const WARNING_ONLY = process.argv.includes('--warning-only');
const ALL = process.argv.includes('--all');
const TAG = 'VET-AUTO:';
const SYSTEM_TABS = ['nguoi dung', 'nhat ky', 'muc tieu'];

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : fallback;
}

(async () => {
  const wanted = arg('sheet', '');
  const gid = Number(arg('gid', '0')) || 0;
  if (!wanted && !gid && !ALL) {
    console.error('\n❌ Thiếu --sheet "THÁNG 1-2027" (hoặc --gid=... / --all).\n');
    process.exit(1);
  }
  const sheets = getSheetsClient();
  const raw = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: 'sheets(properties(sheetId,title,hidden),protectedRanges(protectedRangeId,range,description,warningOnly,editors))'
  });
  const sheetList = raw.data.sheets || [];

  const targets = [];
  if (ALL) {
    for (const s of sheetList) {
      const p = s.properties;
      if (p.hidden) continue;
      if (isBackupSheet(p.title)) continue;
      if (SYSTEM_TABS.includes(foldVN(p.title))) continue;
      if (foldVN(p.title) === 'thang 12') continue; // tab thật đang tạm khoá
      targets.push({ sheetId: p.sheetId, title: p.title, protectedRanges: s.protectedRanges || [] });
    }
    if (targets.length === 0) {
      console.log('\n✓ Không có tab nào cần đặt vùng bảo vệ.\n');
      return;
    }
  } else {
    const sh = gid
      ? sheetList.find(s => Number(s.properties.sheetId) === gid)
      : sheetList.find(s => normalizeCell(s.properties.title) === normalizeCell(wanted));
    if (!sh) {
      console.error(`\n❌ Không tìm thấy tab "${wanted || gid}".\n`);
      process.exit(1);
    }
    const title = sh.properties.title;
    if (foldVN(title) === 'thang 12') {
      console.error('\n⛔ Tab THÁNG 12 đang tạm khoá theo yêu cầu — không đặt/gỡ bảo vệ tự động trên tab này.\n');
      process.exit(1);
    }
    targets.push({
      sheetId: sh.properties.sheetId,
      title,
      protectedRanges: sh.protectedRanges || []
    });
  }

  if (REMOVE) {
    let removed = 0;
    for (const t of targets) {
      const mine = (t.protectedRanges || []).filter(p => String(p.description || '').startsWith(TAG));
      if (mine.length === 0) {
        console.log(`\n✓ Tab "${t.title}" không có vùng ${TAG} nào để gỡ.`);
        continue;
      }
      console.log(`\nGỡ ${mine.length} vùng ${TAG} trên "${t.title}":`);
      mine.forEach(p => console.log(`   - ${p.description || p.protectedRangeId}`));
      if (!APPLY) continue;
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId: SPREADSHEET_ID,
        requestBody: {
          requests: mine.map(p => ({ deleteProtectedRange: { protectedRangeId: p.protectedRangeId } }))
        }
      });
      removed += mine.length;
    }
    if (!APPLY) {
      console.log('\n(Chỉ xem trước) Thêm --yes để gỡ.\n');
      return;
    }
    invalidateMetaCache();
    console.log(`\n✅ Đã gỡ ${removed} vùng bảo vệ.\n`);
    return;
  }

  const extraEditors = String(arg('editors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
  const editors = mergeEditors(extraEditors);
  let total = 0;
  for (const t of targets) {
    const data = await getPlan(sheets, t.title, { extraEditors, warningOnly: WARNING_ONLY });
    console.log(`\nTab: ${data.title} (gid ${data.sheetId}) · bảng: ${data.tablesCount}` +
      (data.tablesCount === 0 ? ' (bảo vệ ô công thức)' : ''));
    console.log(`Vùng sẽ thêm: ${data.plan.length} (${WARNING_ONLY ? 'chỉ cảnh báo' : 'chặn sửa, whitelist: ' + editors.join(', ')})`);
    data.plan.forEach(p => {
      console.log(`   - ${p.description}: rows ${p.startRowIndex}-${p.endRowIndex - 1}, ` +
        `cols ${p.startColumnIndex}-${p.endColumnIndex - 1}`);
    });
    if (APPLY && data.plan.length > 0) {
      await applyPlan(sheets, data);
      total += data.plan.length;
    }
  }
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để đặt vùng bảo vệ.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }
  console.log(`\n✅ Đã đặt ${total} vùng bảo vệ.\n`);
})().catch(e => {
  console.error('\n❌ Lỗi đặt vùng bảo vệ:', e.message, '\n');
  process.exit(1);
});
