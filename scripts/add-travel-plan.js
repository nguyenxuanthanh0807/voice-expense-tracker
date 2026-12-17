#!/usr/bin/env node
// =====================================================
// ADD TRAVEL PLAN — thêm bảng "KẾ HOẠCH CHI TIẾT" vào tab tổng kết du lịch
//
// Việc script làm trên tab TỔNG KẾT <tên>:
//   1) Chèn 1 khối trống ngay TRƯỚC "CHƯA PHÂN NHÓM" (khối này phải ở cuối
//      vì QUERY tự tràn xuống).
//   2) Ghi khối A:H: Ngày | Giờ | Hoạt động | Địa điểm | Nhóm | Dự kiến | Ai trả | Ghi chú
//      + dòng "Tổng plan" và ô kiểm tra lệch với bảng THEO NHÓM.
//   3) Giữ nguyên số đang có: mỗi nhóm có Dự kiến > 0 được tạo 1 dòng "mồi".
//   4) Đổi cột "Dự kiến" của bảng THEO NHÓM sang =SUMIF(...) trỏ vào khối plan.
//
// An toàn:
//   - Mặc định CHỈ XEM. Thêm --yes mới ghi.
//   - Nếu cột Dự kiến đã là công thức (đã có plan) thì dừng, không ghi gì.
//   - Không xoá dòng nào, không đụng cột khác.
//
// Chạy:
//   npm run backup:tab -- --sheet "TỔNG KẾT ĐÀ LẠT" --yes
//   npm run add-travel-plan -- --sheet "TỔNG KẾT ĐÀ LẠT"
//   npm run add-travel-plan -- --sheet "TỔNG KẾT ĐÀ LẠT" --yes
// =====================================================

require('dotenv').config();
const path = require('path');
const {
  getSheetsClient, getSpreadsheetMeta
} = require(path.join(__dirname, '..', 'server.js'));
const { SPREADSHEET_ID } = require('../src/config');
const { invalidateValuesCache } = require('../src/sheets-client');
const { foldVN } = require('../src/sheet-templates');
const {
  planBlock, planSumFormula, planFormatRequests
} = require('../src/sheet-plan');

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

const SHEET = arg('sheet', null);
const MAX_ROWS = 200;

const toNum = v => {
  const n = Number(String(v == null ? '' : v).replace(/[^\d.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};
const cell = (row, i) => (row && row[i] != null ? String(row[i]) : '');

/** Tìm bảng THEO NHÓM + khối CHƯA PHÂN NHÓM trong tab tổng kết */
async function scanSummary(sheets, title) {
  const [formulas, raw] = await Promise.all([
    sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A1:H${MAX_ROWS}`,
      valueRenderOption: 'FORMULA'
    }),
    sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: `'${title}'!A1:H${MAX_ROWS}`,
      valueRenderOption: 'UNFORMATTED_VALUE'
    })
  ]);
  const fRows = formulas.data.values || [];
  const vRows = raw.data.values || [];

  const headerRow = fRows.findIndex(r =>
    foldVN(cell(r, 0)) === 'nhom' && foldVN(cell(r, 1)) === 'du kien') + 1;

  let totalRow = 0;
  const cats = [];
  for (let i = headerRow; headerRow && i < fRows.length; i++) {
    const label = cell(fRows[i], 0).trim();
    if (!label) continue;
    if (foldVN(label).startsWith('tong cong')) { totalRow = i + 1; break; }
    cats.push({
      row: i + 1,
      label,
      amount: toNum(cell(vRows[i], 1)),
      formula: cell(fRows[i], 1)
    });
  }

  const unassignedRow = fRows.findIndex(r => foldVN(cell(r, 0)) === 'chua phan nhom') + 1;
  return { headerRow, totalRow, cats, unassignedRow };
}

(async () => {
  const sheets = getSheetsClient();
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const summaries = meta.filter(m => foldVN(m.title).startsWith('tong ket'));

  if (!SHEET) {
    console.error('\n❌ Thiếu --sheet. Tab tổng kết hiện có:');
    summaries.forEach(m => console.error(`   - ${m.title}`));
    console.error('');
    process.exit(1);
  }
  const sheet = summaries.find(m => m.title === SHEET);
  if (!sheet) {
    console.error(`\n❌ Không thấy tab tổng kết "${SHEET}".`);
    summaries.forEach(m => console.error(`   - ${m.title}`));
    console.error('');
    process.exit(1);
  }

  const scan = await scanSummary(sheets, sheet.title);
  if (!scan.headerRow) {
    console.error(`\n❌ Tab "${sheet.title}" không có bảng THEO NHÓM (Nhóm | Dự kiến).\n`);
    process.exit(1);
  }
  if (!scan.totalRow) {
    console.error(`\n❌ Không thấy dòng "Tổng cộng" của bảng THEO NHÓM.\n`);
    process.exit(1);
  }
  if (!scan.unassignedRow) {
    console.error(`\n❌ Không thấy mục "CHƯA PHÂN NHÓM" để chèn khối plan phía trên.\n`);
    process.exit(1);
  }
  const already = scan.cats.filter(c => c.formula.trim().startsWith('='));
  if (already.length > 0) {
    console.error(
      `\n❌ Cột Dự kiến đã là công thức (${already.map(c => c.label).join(', ')}) — ` +
      'tab này đã có bảng plan, không ghi gì.\n'
    );
    process.exit(1);
  }

  const seeds = scan.cats
    .filter(c => c.amount > 0)
    .map(c => ({ nhom: c.label, amount: c.amount, ghiChu: 'chưa chi tiết' }));

  // Tiêu đề khối plan đặt đúng vị trí "CHƯA PHÂN NHÓM" cũ; khối đó bị đẩy xuống
  const plan = planBlock({
    titleRow: scan.unassignedRow,
    catTotalRow: scan.totalRow,
    seeds
  });
  const insertCount = plan.rows.length + 1; // + 1 dòng trống sau dòng tổng

  console.log(`\nTab: ${sheet.title} (gid ${sheet.sheetId})`);
  console.log(`Bảng THEO NHÓM: dòng ${scan.headerRow}, tổng cộng dòng ${scan.totalRow}`);
  console.log(`Chèn ${insertCount} dòng trống trước dòng ${scan.unassignedRow} (CHƯA PHÂN NHÓM)`);
  console.log(`Khối plan: tiêu đề dòng ${plan.titleRow}, header ${plan.headerRow}, ` +
    `nhập ${plan.firstRow}–${plan.lastRow}, tổng ${plan.totalRow}`);
  console.log(`Giữ nguyên số dự kiến: ${seeds.length} dòng mồi ` +
    `(${seeds.map(s => `${s.nhom} ${s.amount}`).join(', ') || 'không có'})`);
  console.log('Đổi cột Dự kiến:');
  scan.cats.forEach(c => {
    console.log(`  B${c.row}  ${c.amount}  →  ${planSumFormula(plan, c.row)}`);
  });
  console.log(`Tổng plan: F${plan.totalRow} =SUM(F${plan.firstRow}:F${plan.lastRow}) ` +
    `(hiện tại B${scan.totalRow} = ${scan.cats.reduce((s, c) => s + c.amount, 0)})`);

  if (!APPLY) {
    console.log('\nDry-run: thêm --yes để ghi. (Nên chạy backup:tab trước.)\n');
    return;
  }

  // 1) Chèn dòng trống.
  //    inheritFromBefore: false có chủ đích — khối plan được style lại TOÀN BỘ ở bước 3
  //    (màu, font, số, dropdown), không kế thừa style dòng tổng của bảng phía trên.
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        insertDimension: {
          range: {
            sheetId: sheet.sheetId,
            dimension: 'ROWS',
            startIndex: scan.unassignedRow - 1,
            endIndex: scan.unassignedRow - 1 + insertCount
          },
          inheritFromBefore: false
        }
      }]
    }
  });

  // 2) Ghi khối plan + công thức Dự kiến theo nhóm
  const data = [{
    range: `'${sheet.title}'!A${plan.titleRow}:H${plan.totalRow}`,
    values: plan.rows
  }];
  scan.cats.forEach(c => {
    data.push({
      range: `'${sheet.title}'!B${c.row}`,
      values: [[planSumFormula(plan, c.row)]]
    });
  });
  await sheets.spreadsheets.values.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: { valueInputOption: 'USER_ENTERED', data }
  });

  // 3) Format: màu, định dạng số, dropdown, độ rộng cột
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: planFormatRequests(sheet.sheetId, plan, {
        categories: scan.cats.map(c => c.label)
      })
    }
  });

  invalidateValuesCache(sheet.title);
  console.log(`\n✅ Đã thêm khối plan + ${scan.cats.length} công thức Dự kiến.`);

  // 4) Đọc lại để chắc số không lệch
  const check = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheet.title}'!B${scan.cats[0].row}:B${scan.totalRow}`,
    valueRenderOption: 'UNFORMATTED_VALUE'
  });
  const got = (check.data.values || []).map(r => toNum(r[0]));
  let ok = true;
  scan.cats.forEach((c, i) => {
    const want = c.amount;
    const same = Math.abs((got[i] || 0) - want) < 0.5;
    if (!same) ok = false;
    console.log(`  ${same ? '✓' : '⚠'} ${c.label}: ${got[i]} (mong đợi ${want})`);
  });
  console.log(ok
    ? '\n✅ Số dự kiến khớp y như trước.\n'
    : '\n⚠ Có dòng lệch — kiểm tra lại tab trước khi dùng.\n');
})().catch(e => {
  console.error('\n❌ Lỗi:', e.message, '\n');
  process.exit(1);
});
