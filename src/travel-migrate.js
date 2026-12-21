// =====================================================
// TRAVEL-MIGRATE — đọc dữ liệu tab du lịch cũ và đổ sang layout mới
// Hàm THUẦN: không gọi Google API.
// =====================================================

const { foldVN } = require('./sheet-templates');
const { findPlanBlock } = require('./sheet-clone');

const INPUT_KEYS = {
  'tu ngay': 'tuNgay',
  'den ngay': 'denNgay',
  'anh gop': 'anhGop',
  'em gop': 'emGop',
  'quy gop': 'quyGop',
  'ngan sach du kien': 'nganSach'
};

function cellText(v) {
  return v == null ? '' : String(v);
}

/** Đọc dữ liệu người dùng từ tab tổng kết + tab dữ liệu cũ */
function extractTravelData(summaryValues, dataValues) {
  const rows = Array.isArray(summaryValues) ? summaryValues : [];
  let tripName = '';
  const inputs = {};

  rows.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      const label = foldVN(cellText(v));
      if (label === 'chuyen di') {
        tripName = cellText((row || [])[c + 1]).trim();
      } else if (INPUT_KEYS[label]) {
        inputs[INPUT_KEYS[label]] = (row || [])[c + 1];
      }
    });
  });
  if (!tripName) throw new Error('Tab tổng kết cũ thiếu tên chuyến.');

  const plan = findPlanBlock(rows);
  const planRows = [];
  for (let r = plan.firstRow; r <= plan.lastRow; r++) {
    const row = rows[r] || [];
    const line = [];
    for (let c = plan.titleCol; c < plan.titleCol + 8; c++) {
      line.push(row[c] === undefined || row[c] === null ? '' : row[c]);
    }
    planRows.push(line);
  }
  while (planRows.length > 0 &&
    planRows[planRows.length - 1].every(v => cellText(v).trim() === '')) {
    planRows.pop();
  }

  const dataRows = [];
  (Array.isArray(dataValues) ? dataValues : []).forEach((row, idx) => {
    if (idx === 0) return; // bỏ header
    const cells = [];
    for (let c = 0; c < 6; c++) {
      const v = row && row[c];
      cells.push(v === undefined || v === null ? '' : v);
    }
    // Dòng chỉ có checkbox FALSE (trống) coi như không có khoản chi
    const hasContent = [0, 1, 2, 4, 5].some(c => cellText(cells[c]).trim() !== '');
    if (hasContent) dataRows.push(cells);
  });

  return { tripName, inputs, planRows, dataRows };
}

/** Tính edits đổ dữ liệu cũ vào tab tổng kết mới (đã clone layout Đà Lạt) */
function applyTravelDataEdits(summaryValues, data) {
  const rows = Array.isArray(summaryValues) ? summaryValues : [];
  const map = new Map();
  const add = (row1, col0, value) => {
    map.set(`${row1}:${col0}`, { row: row1, col: col0, value });
  };

  rows.forEach((row, r) => {
    (row || []).forEach((v, c) => {
      const label = foldVN(cellText(v));
      if (label === 'chuyen di' && data.tripName) {
        add(r + 1, c + 1, data.tripName);
      } else if (INPUT_KEYS[label]) {
        const val = data.inputs ? data.inputs[INPUT_KEYS[label]] : undefined;
        if (val !== undefined && val !== null && cellText(val).trim() !== '') {
          add(r + 1, c + 1, val);
        }
      }
    });
  });

  const plan = findPlanBlock(rows);
  const capacity = plan.lastRow - plan.firstRow + 1;
  const planRows = data.planRows || [];
  if (planRows.length > capacity) {
    throw new Error(`Kế hoạch có ${planRows.length} dòng, vượt ${capacity} dòng của mẫu.`);
  }
  planRows.forEach((line, i) => {
    const r = plan.firstRow + i;
    for (let c = 0; c < 8; c++) {
      const v = line[c];
      if (cellText(v).trim() !== '') add(r + 1, plan.titleCol + c, v);
    }
  });

  return Array.from(map.values());
}

module.exports = { extractTravelData, applyTravelDataEdits };
