// =====================================================
// TEST SHEET-PLAN — khối "KẾ HOẠCH CHI TIẾT" (hàm thuần)
// =====================================================

const test = require('node:test');
const assert = require('node:assert');

const {
  PLAN_HEADERS, PLAN_INPUT_ROWS, PLAN_WIDTHS,
  planBlock, planSumFormula, planFormatRequests
} = require('../src/sheet-plan');

test('planBlock — dựng đúng vị trí dòng và header A:H', () => {
  const plan = planBlock({ titleRow: 34, catTotalRow: 27 });
  assert.strictEqual(plan.hintRow, 35);
  assert.strictEqual(plan.headerRow, 36);
  assert.strictEqual(plan.firstRow, 37);
  assert.strictEqual(plan.lastRow, 37 + PLAN_INPUT_ROWS - 1);
  assert.strictEqual(plan.totalRow, plan.lastRow + 1);
  assert.strictEqual(plan.rows.length, 3 + PLAN_INPUT_ROWS + 1);

  assert.deepStrictEqual(plan.rows[0], ['KẾ HOẠCH CHI TIẾT']);
  assert.deepStrictEqual(plan.rows[2], PLAN_HEADERS);
  assert.deepStrictEqual(plan.rows[3], Array(8).fill(''));
});

test('planBlock — dòng tổng và ô kiểm tra', () => {
  const plan = planBlock({ titleRow: 36, catTotalRow: 27 });
  const total = plan.rows[plan.rows.length - 1];
  assert.strictEqual(total[0], 'Tổng plan');
  assert.strictEqual(total[5], `=SUM($F$${plan.firstRow}:$F$${plan.lastRow})`);
  assert.match(total[7], /IF\(\$F\$\d+=\$B\$27/);
  assert.match(total[7], /có dòng chưa chọn Nhóm/);
});

test('planBlock — dòng "mồi" giữ nguyên số dự kiến cũ', () => {
  const plan = planBlock({
    titleRow: 40,
    seeds: [
      { nhom: 'Ăn uống', amount: 3000000 },
      { nhom: 'Thuê xe', amount: 360000, ghiChu: 'chưa chi tiết' }
    ]
  });
  const first = plan.rows[3];
  assert.deepStrictEqual(first, ['', '', 'Ăn uống', '', 'Ăn uống', 3000000, '', 'chưa chi tiết']);
  assert.deepStrictEqual(plan.rows[4], ['', '', 'Thuê xe', '', 'Thuê xe', 360000, '', 'chưa chi tiết']);
  assert.deepStrictEqual(plan.rows[5], Array(8).fill(''));
  // Không đủ chỗ thì bỏ bớt seed, không ghi đè dòng tổng
  const many = planBlock({
    titleRow: 1,
    seeds: Array.from({ length: PLAN_INPUT_ROWS + 3 }, (_, i) => ({ nhom: 'X' + i, amount: 1 }))
  });
  assert.strictEqual(many.rows.length, 3 + PLAN_INPUT_ROWS + 1);
});

test('planBlock — dòng mồi ép số, chặn titleRow sai', () => {
  const plan = planBlock({ titleRow: 5, seeds: [{ nhom: 'A', amount: '1500000' }] });
  assert.strictEqual(plan.rows[3][5], 1500000);
  assert.strictEqual(planBlock({ titleRow: 5, seeds: [{ nhom: 'B' }] }).rows[3][5], 0);
  assert.throws(() => planBlock({ titleRow: 0 }), /titleRow/);
  assert.throws(() => planBlock({}), /titleRow/);
});

test('planSumFormula — SUMIF trỏ đúng khoảng plan cùng tab', () => {
  const plan = planBlock({ titleRow: 34 });
  assert.strictEqual(
    planSumFormula(plan, 20),
    `=SUMIF($E$37:$E$60;A20;$F$37:$F$60)`
  );
});

test('planFormatRequests — có màu, số, dropdown và độ rộng', () => {
  const plan = planBlock({ titleRow: 34, catTotalRow: 27 });
  const reqs = planFormatRequests(99, plan, { categories: ['Ăn uống', 'Thuê xe'] });
  assert.ok(reqs.length > 8);
  assert.ok(reqs.every(r => r.repeatCell || r.setDataValidation || r.updateDimensionProperties));

  const validation = reqs.filter(r => r.setDataValidation).map(r => r.setDataValidation.rule);
  assert.strictEqual(validation.length, 2);
  assert.deepStrictEqual(
    validation[0].condition.values.map(v => v.userEnteredValue),
    ['Ăn uống', 'Thuê xe']
  );
  assert.deepStrictEqual(
    validation[1].condition.values.map(v => v.userEnteredValue),
    ['Anh', 'Em']
  );

  const widths = reqs.filter(r => r.updateDimensionProperties);
  assert.strictEqual(widths.length, PLAN_WIDTHS.length);
  assert.strictEqual(widths[0].updateDimensionProperties.properties.pixelSize, PLAN_WIDTHS[0]);
  // Ô ngày (cột A) phải là định dạng ngày
  const dateFmt = reqs.find(r =>
    r.repeatCell && r.repeatCell.range.startColumnIndex === 0 &&
    r.repeatCell.range.startRowIndex === plan.firstRow - 1 &&
    r.repeatCell.cell.userEnteredFormat.numberFormat);
  assert.strictEqual(dateFmt.repeatCell.cell.userEnteredFormat.numberFormat.type, 'DATE');
});
