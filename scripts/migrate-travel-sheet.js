#!/usr/bin/env node
// =====================================================
// MIGRATE TRAVEL SHEET — chuyển tab du lịch cũ sang layout gốc ĐÀ LẠT
//
// Việc script làm:
//   1) Đọc dữ liệu tab cũ: tên chuyến, ngày, tiền góp, ngân sách, plan, khoản chi.
//   2) Nhân bản 2 tab gốc ĐÀ LẠT sang tên tạm, đổ dữ liệu cũ vào đúng ô mới.
//   3) Kiểm tra xong mới xoá tab cũ + đổi tên tab mới về tên cũ.
//
// Mặc định CHỈ XEM. Thêm --yes để ghi.
// Chạy backup:tab cho 2 tab cũ trước khi chạy --yes.
//
// Ví dụ:
//   npm run backup:tab -- --sheet "DU LỊCH Phước hải" --yes
//   npm run backup:tab -- --sheet "TỔNG KẾT Phước hải" --yes
//   node scripts/migrate-travel-sheet.js --name "Phước hải"
//   node scripts/migrate-travel-sheet.js --name "Phước hải" --yes
// =====================================================

require('dotenv').config();
const path = require('path');
const app = require(path.join(__dirname, '..', 'server.js'));
const { SPREADSHEET_ID } = require('../src/config');
const { getSpreadsheetMeta, invalidateMetaCache, invalidateValuesCache } = require('../src/sheets-client');
const { foldVN, TRAVEL_GOLDEN } = require('../src/sheet-templates');
const { cloneTravelSheet, deleteSheets, editToRequest, rewriteSheetRefs } = require('../src/sheet-clone');
const { extractTravelData, applyTravelDataEdits } = require('../src/travel-migrate');

const APPLY = process.argv.includes('--yes');

function arg(name, fallback) {
  const hit = process.argv.find(a => a.startsWith(`--${name}=`));
  if (hit) return hit.slice(name.length + 3).replace(/^"|"$/g, '');
  const idx = process.argv.indexOf(`--${name}`);
  if (idx >= 0 && process.argv[idx + 1] && !process.argv[idx + 1].startsWith('--')) {
    return process.argv[idx + 1].replace(/^"|"$/g, '');
  }
  return fallback;
}

const NAME = arg('name', '').trim();
const DATA_TITLE = `DU LỊCH ${NAME}`.trim();
const SUMMARY_TITLE = `TỔNG KẾT ${NAME}`.trim();
const TMP_DATA_TITLE = `${DATA_TITLE} (MIGRATE)`.slice(0, 95);
const TMP_SUMMARY_TITLE = `${SUMMARY_TITLE} (MIGRATE)`.slice(0, 95);

const toNum = v => {
  const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

function quoteTitle(title) {
  return `'${String(title).replace(/'/g, "''")}'`;
}

function findTitle(meta, title) {
  return meta.find(m => foldVN(m.title) === foldVN(title));
}

async function readValues(sheets, title, render) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quoteTitle(title)}!A1:Z`,
    valueRenderOption: render
  });
  return res.data.values || [];
}

async function applyEdits(sheets, sheetId, edits) {
  const requests = edits.map(e => editToRequest(sheetId, e));
  if (requests.length === 0) return 0;
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { requests }
  });
  return requests.length;
}

async function main() {
  if (!NAME) {
    console.error('\n❌ Thiếu --name (vd --name "Phước hải").');
    process.exit(1);
  }
  if (foldVN(NAME) === foldVN('ĐÀ LẠT')) {
    console.error('\n❌ Không migrate chính tab gốc ĐÀ LẠT.');
    process.exit(1);
  }

  const sheets = app.getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const srcData = findTitle(meta, DATA_TITLE);
  const srcSummary = findTitle(meta, SUMMARY_TITLE);
  const goldenData = findTitle(meta, TRAVEL_GOLDEN.dataTitle);
  const goldenSummary = findTitle(meta, TRAVEL_GOLDEN.summaryTitle);
  const missing = [
    !srcData ? DATA_TITLE : null,
    !srcSummary ? SUMMARY_TITLE : null,
    !goldenData ? TRAVEL_GOLDEN.dataTitle : null,
    !goldenSummary ? TRAVEL_GOLDEN.summaryTitle : null
  ].filter(Boolean);
  if (missing.length) {
    console.error(`\n❌ Không tìm thấy tab: ${missing.join(', ')}`);
    process.exit(1);
  }
  if (findTitle(meta, TMP_DATA_TITLE) || findTitle(meta, TMP_SUMMARY_TITLE)) {
    console.error(`\n❌ Đã có tab tạm "${TMP_DATA_TITLE}" / "${TMP_SUMMARY_TITLE}" — xử lý tay trước.`);
    process.exit(1);
  }

  const [oldSummary, oldData] = await Promise.all([
    readValues(sheets, SUMMARY_TITLE, 'FORMULA'),
    readValues(sheets, DATA_TITLE, 'UNFORMATTED_VALUE')
  ]);
  const data = extractTravelData(oldSummary, oldData);
  const expectedPlan = data.planRows.reduce((s, r) => s + toNum(r[5]), 0);
  const expectedFund = toNum(data.inputs.anhGop) + toNum(data.inputs.emGop) + toNum(data.inputs.quyGop);
  const expectedSpent = data.dataRows.reduce((s, r) => s + toNum(r[2]), 0);

  console.log(`\nNguồn      : ${DATA_TITLE} / ${SUMMARY_TITLE}`);
  console.log(`Chuyến đi  : ${data.tripName}`);
  console.log(`Từ / đến   : ${data.inputs.tuNgay || '-'} → ${data.inputs.denNgay || '-'}`);
  console.log(`Anh/Em/Quỹ : ${toNum(data.inputs.anhGop)} / ${toNum(data.inputs.emGop)} / ${toNum(data.inputs.quyGop)} = ${expectedFund}`);
  console.log(`Ngân sách  : ${toNum(data.inputs.nganSach)}`);
  console.log(`Plan       : ${data.planRows.length} dòng, dự kiến ${expectedPlan}`);
  console.log(`Khoản chi  : ${data.dataRows.length} dòng, đã chi ${expectedSpent}`);
  console.log(`Tab mới    : ${DATA_TITLE} / ${SUMMARY_TITLE}`);

  if (!APPLY) {
    console.log('\nDry-run: chưa ghi gì. Backup 2 tab cũ rồi thêm --yes để chạy.\n');
    return;
  }

  let tempIds = [];
  let oldDeleted = false;
  try {
    const created = await cloneTravelSheet(sheets, {
      name: data.tripName,
      dataTitle: TMP_DATA_TITLE,
      summaryTitle: TMP_SUMMARY_TITLE,
      meta
    });
    tempIds = [created.dataSheetId, created.summarySheetId];

    // Đổ dữ liệu cũ vào tab tổng kết tạm
    const tmpSummary = await readValues(sheets, TMP_SUMMARY_TITLE, 'FORMULA');
    const edits = applyTravelDataEdits(tmpSummary, data);
    await applyEdits(sheets, created.summarySheetId, edits);

    // Đổ khoản chi cũ (nếu có) vào tab dữ liệu tạm
    if (data.dataRows.length > 0) {
      const lastCol = 'F';
      await sheets.spreadsheets.values.update({
        spreadsheetId: SPREADSHEET_ID,
        range: `${quoteTitle(TMP_DATA_TITLE)}!A2:${lastCol}${1 + data.dataRows.length}`,
        valueInputOption: 'RAW',
        requestBody: { values: data.dataRows }
      });
    }

    // Xoá 2 tab cũ rồi đổi tên tab tạm về tên cũ
    await deleteSheets(sheets, [srcData.sheetId, srcSummary.sheetId]);
    oldDeleted = true;
    await sheets.spreadsheets.batchUpdate({
      spreadsheetId: SPREADSHEET_ID,
      requestBody: {
        requests: [
          {
            updateSheetProperties: {
              properties: { sheetId: created.dataSheetId, title: DATA_TITLE },
              fields: 'title'
            }
          },
          {
            updateSheetProperties: {
              properties: { sheetId: created.summarySheetId, title: SUMMARY_TITLE },
              fields: 'title'
            }
          }
        ]
      }
    });

    // Đổi tham chiếu công thức từ tên tạm sang tên cuối (nếu Google chưa tự đổi)
    const finalSummary = await readValues(sheets, SUMMARY_TITLE, 'FORMULA');
    const refEdits = [];
    finalSummary.forEach((row, r) => {
      (row || []).forEach((v, c) => {
        if (typeof v !== 'string' || !v.startsWith('=')) return;
        const next = rewriteSheetRefs(v, TMP_DATA_TITLE, DATA_TITLE);
        if (next !== v) refEdits.push({ row: r + 1, col: c, value: next });
      });
    });
    await applyEdits(sheets, created.summarySheetId, refEdits);

    invalidateMetaCache();
    invalidateValuesCache(DATA_TITLE);
    invalidateValuesCache(SUMMARY_TITLE);

    // Kiểm tra lại số liệu sau khi đổi tên
    const checkSummary = await readValues(sheets, SUMMARY_TITLE, 'UNFORMATTED_VALUE');
    const cell = (row, col) => (checkSummary[row - 1] || [])[col];
    const gotFund = toNum(cell(11, 1));
    const gotBudget = toNum(cell(4, 4));
    const gotPlan = toNum(cell(36, 12));
    const gotSpent = toNum(cell(5, 4));
    console.log(`\n✅ Đã migrate ${DATA_TITLE} / ${SUMMARY_TITLE}`);
    console.log(`   Tổng quỹ : ${gotFund} (mong đợi ${expectedFund})`);
    console.log(`   Ngân sách: ${gotBudget} (mong đợi ${toNum(data.inputs.nganSach)})`);
    console.log(`   Tổng plan: ${gotPlan} (mong đợi ${expectedPlan})`);
    console.log(`   Đã chi   : ${gotSpent} (mong đợi ${expectedSpent})`);
    const ok = Math.abs(gotFund - expectedFund) < 0.5 &&
      Math.abs(gotBudget - toNum(data.inputs.nganSach)) < 0.5 &&
      Math.abs(gotPlan - expectedPlan) < 0.5 &&
      Math.abs(gotSpent - expectedSpent) < 0.5;
    if (!ok) {
      console.warn('\n⚠ Số liệu kiểm tra chưa khớp — mở Sheet xem lại (backup vẫn còn).');
      process.exitCode = 1;
    }
  } catch (e) {
    if (!oldDeleted && tempIds.length > 0) {
      await deleteSheets(sheets, tempIds).catch(() => {});
      console.error('\n❌ Lỗi trước khi xoá tab cũ — đã xoá tab tạm, tab cũ còn nguyên.');
    } else if (oldDeleted) {
      console.error('\n❌ Lỗi SAU khi đã xoá tab cũ — kiểm tra tab mới/backup trước khi làm tiếp.');
    }
    throw e;
  }
}

main().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
