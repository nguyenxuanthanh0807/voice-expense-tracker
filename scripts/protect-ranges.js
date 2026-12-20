#!/usr/bin/env node
// =====================================================
// PROTECT RANGES — đặt vùng bảo vệ cho cột công thức / dòng tiêu đề / dòng tổng
//
// Xem trước:  npm run protect:ranges -- --sheet "THÁNG 1-2027"
// Thực hiện:  npm run protect:ranges -- --sheet "THÁNG 1-2027" --yes
// Gỡ vùng VET-AUTO: npm run protect:ranges -- --sheet "..." --remove --yes
// Chế độ cảnh báo: thêm --warning-only
//
// Mặc định KHÔNG cho phép chạy trên tab THÁNG 12 (dữ liệu thật đang tạm khoá).
// =====================================================
'use strict';

require('dotenv').config();
const { SPREADSHEET_ID, OWNER_EMAILS } = require('../src/config');
const {
  getSheetsClient, getSpreadsheetMeta, getServiceAccountEmail,
  readAllValues, invalidateMetaCache
} = require('../src/sheets-client');
const { detectTables, normalizeCell } = require('../src/tables');
const { foldVN } = require('../src/month-tab');
const { buildProtectionPlan, buildFormulaProtectionPlan, rangesOverlap } = require('../src/protect-plan');

const APPLY = process.argv.includes('--yes');
const REMOVE = process.argv.includes('--remove');
const WARNING_ONLY = process.argv.includes('--warning-only');
const TAG = 'VET-AUTO:';

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith('--')
    ? process.argv[i + 1].replace(/^"|"$/g, '') : fallback;
}
const quote = t => `'${String(t).replace(/'/g, "''")}'`;

(async () => {
  const wanted = arg('sheet', '');
  const gid = Number(arg('gid', '0')) || 0;
  if (!wanted && !gid) {
    console.error('\n❌ Thiếu --sheet "THÁNG 1-2027" (hoặc --gid=...).\n');
    process.exit(1);
  }
  const sheets = getSheetsClient();
  const raw = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: 'sheets(properties(sheetId,title,hidden),protectedRanges(protectedRangeId,range,description,warningOnly,editors))'
  });
  const sheetList = raw.data.sheets || [];
  const sh = gid
    ? sheetList.find(s => Number(s.properties.sheetId) === gid)
    : sheetList.find(s => normalizeCell(s.properties.title) === normalizeCell(wanted));
  if (!sh) {
    console.error(`\n❌ Không tìm thấy tab "${wanted || gid}".\n`);
    process.exit(1);
  }
  const sheetId = sh.properties.sheetId;
  const title = sh.properties.title;
  if (foldVN(title) === 'thang 12') {
    console.error('\n⛔ Tab THÁNG 12 đang tạm khoá theo yêu cầu — không đặt/gỡ bảo vệ tự động trên tab này.\n');
    process.exit(1);
  }
  const existing = sh.protectedRanges || [];

  if (REMOVE) {
    const mine = existing.filter(p => String(p.description || '').startsWith(TAG));
    if (mine.length === 0) {
      console.log(`\n✓ Tab "${title}" không có vùng ${TAG} nào để gỡ.\n`);
      return;
    }
    console.log(`\nGỡ ${mine.length} vùng ${TAG} trên "${title}":`);
    mine.forEach(p => console.log(`   - ${p.description || p.protectedRangeId}`));
    if (!APPLY) {
      console.log('\n(Chỉ xem trước) Thêm --yes để gỡ.\n');
      return;
    }
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: mine.map(p => ({ deleteProtectedRange: { protectedRangeId: p.protectedRangeId } }))
      }
    });
    invalidateMetaCache();
    console.log(`\n✅ Đã gỡ ${mine.length} vùng bảo vệ.\n`);
    return;
  }

  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const shMeta = meta.find(m => Number(m.sheetId) === Number(sheetId));
  const rows = await readAllValues(sheets, title, { fresh: true });
  const tables = detectTables(rows, (shMeta && shMeta.tables) || []);
  const fRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quote(title)}!A1:AZ`,
    valueRenderOption: 'FORMULA'
  });
  const formulaRows = fRes.data.values || [];
  const basePlan = tables.length === 0
    ? []
    : buildProtectionPlan({ sheetId, tables, formulaRows });
  // Bảo vệ thêm mọi ô công thức còn thiếu (vd tab TỔNG KẾT có nhiều công thức ngoài bảng)
  for (const fp of buildFormulaProtectionPlan({ sheetId, formulaRows })) {
    if (basePlan.some(p => rangesOverlap(p, fp))) continue;
    basePlan.push(fp);
  }
  if (basePlan.length === 0) {
    console.error(`\n❌ Không nhận ra bảng hay ô công thức nào trong "${title}".\n`);
    process.exit(1);
  }
  const plan = basePlan
    .filter(p => !existing.some(e => e.range && rangesOverlap(p, e.range)));

  const serviceEmail = getServiceAccountEmail();
  const extraEditors = String(arg('editors', '') || '').split(',').map(s => s.trim()).filter(Boolean);
  const editors = [serviceEmail, ...(OWNER_EMAILS || []), ...extraEditors].filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i);
  console.log(`\nTab: ${title} (gid ${sheetId}) · bảng: ${tables.length}` +
    (tables.length === 0 ? ' (bảo vệ ô công thức)' : ''));
  console.log(`Vùng sẽ thêm: ${plan.length} (${WARNING_ONLY ? 'chỉ cảnh báo' : 'chặn sửa, whitelist: ' + editors.join(', ')})`);
  plan.forEach(p => {
    console.log(`   - ${p.description}: rows ${p.startRowIndex}-${p.endRowIndex - 1}, ` +
      `cols ${p.startColumnIndex}-${p.endColumnIndex - 1}`);
  });
  if (!APPLY) {
    console.log('\n(Chỉ xem trước) Thêm --yes để đặt vùng bảo vệ.');
    console.log('KHÔNG có dữ liệu nào bị ghi.\n');
    return;
  }
  if (plan.length === 0) {
    console.log('\n✓ Không còn vùng nào cần thêm.\n');
    return;
  }
  const requests = plan.map(p => ({
    addProtectedRange: {
      protectedRange: {
        range: {
          sheetId: p.sheetId,
          startRowIndex: p.startRowIndex,
          endRowIndex: p.endRowIndex,
          startColumnIndex: p.startColumnIndex,
          endColumnIndex: p.endColumnIndex
        },
        description: p.description,
        warningOnly: WARNING_ONLY,
        ...(WARNING_ONLY ? {} : { editors: { users: editors } })
      }
    }
  }));
  for (let i = 0; i < requests.length; i += 100) {
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: { requests: requests.slice(i, i + 100) }
    });
  }
  invalidateMetaCache();
  console.log(`\n✅ Đã đặt ${plan.length} vùng bảo vệ trên "${title}".\n`);
})().catch(e => {
  console.error('\n❌ Lỗi đặt vùng bảo vệ:', e.message, '\n');
  process.exit(1);
});
