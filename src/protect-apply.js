// =====================================================
// PROTECT-APPLY — tính & áp dụng vùng bảo vệ cho 1 tab (dùng chung script)
// =====================================================
'use strict';

const { SPREADSHEET_ID, OWNER_EMAILS } = require('./config');
const {
  getSpreadsheetMeta, getServiceAccountEmail, readAllValues, invalidateMetaCache
} = require('./sheets-client');
const { detectTables, normalizeCell } = require('./tables');
const { buildProtectionPlan, buildFormulaProtectionPlan, rangesOverlap } = require('./protect-plan');

const quote = t => `'${String(t).replace(/'/g, "''")}'`;

function mergeEditors(extraEditors) {
  const extra = Array.isArray(extraEditors) ? extraEditors : [];
  return [getServiceAccountEmail(), ...(OWNER_EMAILS || []), ...extra]
    .filter(Boolean)
    .filter((v, i, a) => a.indexOf(v) === i);
}

async function getPlan(sheets, sheetTitle, opts = {}) {
  const meta = await getSpreadsheetMeta(sheets, { fresh: true });
  const shMeta = meta.find(m => normalizeCell(m.title) === normalizeCell(sheetTitle));
  if (!shMeta) throw new Error(`Không tìm thấy tab "${sheetTitle}".`);
  const rows = await readAllValues(sheets, sheetTitle, { fresh: true });
  const tables = detectTables(rows, shMeta.tables || []);
  const fRes = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `${quote(sheetTitle)}!A1:AZ`,
    valueRenderOption: 'FORMULA'
  });
  const existing = shMeta.protectedRanges || [];
  const formulaRows = fRes.data.values || [];
  const basePlan = buildProtectionPlan({
    sheetId: shMeta.sheetId,
    tables,
    formulaRows
  });
  // Bảo vệ thêm mọi ô công thức ngoài bảng (vd tab TỔNG KẾT du lịch)
  for (const fp of buildFormulaProtectionPlan({ sheetId: shMeta.sheetId, formulaRows })) {
    if (basePlan.some(p => rangesOverlap(p, fp))) continue;
    basePlan.push(fp);
  }
  const plan = basePlan.filter(p => !existing.some(e => e.range && rangesOverlap(p, e.range)));
  return {
    sheetId: shMeta.sheetId,
    title: sheetTitle,
    tablesCount: tables.length,
    plan,
    editors: mergeEditors(opts.extraEditors),
    warningOnly: opts.warningOnly === true
  };
}

async function applyPlan(sheets, data) {
  if (!data || !Array.isArray(data.plan) || data.plan.length === 0) return { added: 0 };
  const requests = data.plan.map(p => ({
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
        warningOnly: data.warningOnly === true,
        ...(data.warningOnly ? {} : { editors: { users: data.editors } })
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
  return { added: data.plan.length };
}

async function protectSheet(sheets, sheetTitle, opts = {}) {
  const data = await getPlan(sheets, sheetTitle, opts);
  if (data.plan.length === 0) return { added: 0, editors: data.editors };
  await applyPlan(sheets, data);
  return { added: data.plan.length, editors: data.editors };
}

module.exports = { getPlan, applyPlan, protectSheet, mergeEditors };
