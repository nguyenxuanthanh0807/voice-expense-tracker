// =====================================================
// COLUMN-RULE — đọc / thêm option cho dropdown (ONE_OF_LIST) của 1 cột
// Hàm thuần + gọi Sheets API đọc grid data (không ghi).
// =====================================================

const { colLetter, normalizeCell } = require('./tables');

/** Đọc rule dropdown (ONE_OF_LIST) hiện có của 1 cột trong vài dòng */
async function readListRule(sheets, spreadsheetId, sheetTitle, colIndex,
  rowFrom = 1, rowTo = 3) {
  const col = colLetter(colIndex + 1);
  const title = String(sheetTitle).replace(/'/g, "''");
  const res = await sheets.spreadsheets.get({
    spreadsheetId,
    ranges: [`'${title}'!${col}${rowFrom}:${col}${rowTo}`],
    includeGridData: true,
    fields: 'sheets(data(rowData(values(dataValidation))))'
  });
  const data = (((res.data.sheets || [])[0] || {}).data || [])[0] || {};
  for (const rd of (data.rowData || [])) {
    for (const cell of ((rd && rd.values) || [])) {
      const dv = cell && cell.dataValidation;
      if (dv && dv.condition && dv.condition.type === 'ONE_OF_LIST') return dv;
    }
  }
  return null;
}

/** Thêm tên nhóm vào rule; giữ nguyên màu dropdown của các nhóm cũ */
function addOptionToRule(rule, name) {
  const values = Array.isArray(rule.condition.values) ? rule.condition.values : [];
  const names = values.map(v => String((v && v.userEnteredValue) || '').trim());
  const existing = names.find(n => normalizeCell(n) === normalizeCell(name));
  if (existing) return { added: false, name: existing, options: names };
  return {
    added: true,
    name,
    options: names.concat([name]),
    rule: {
      condition: { type: 'ONE_OF_LIST', values: values.concat([{ userEnteredValue: name }]) },
      showCustomUi: rule.showCustomUi !== false,
      strict: rule.strict === true
    }
  };
}

/** Bỏ các tên nhóm khỏi rule dropdown; giữ nguyên các option khác */
function removeOptionsFromRule(rule, names) {
  const want = new Set((names || [])
    .map(n => normalizeCell(String(n == null ? '' : n).trim()))
    .filter(Boolean));
  const values = Array.isArray(rule.condition.values) ? rule.condition.values : [];
  const kept = [];
  const removed = [];
  for (const v of values) {
    const n = String((v && v.userEnteredValue) || '').trim();
    if (n && want.has(normalizeCell(n))) removed.push(n);
    else kept.push(v);
  }
  if (removed.length === 0) return { removed: [], rule: null };
  return {
    removed,
    rule: {
      condition: { type: 'ONE_OF_LIST', values: kept },
      showCustomUi: rule.showCustomUi !== false,
      strict: rule.strict === true
    }
  };
}

module.exports = { readListRule, addOptionToRule, removeOptionsFromRule };
