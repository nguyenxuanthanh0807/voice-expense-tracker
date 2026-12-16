#!/usr/bin/env node
// =====================================================
// E2E GHI / HOÀN TÁC (chạy trên tab TEST)
//
// Kiểm tra: ghi khoản chi, tô vàng, xoá highlight cũ, hoàn tác,
// toast đúng dòng, ngày không bị tiền đè, cookie hỏng, service worker.
//
// Chạy:  npm run e2e:write -- --yes
// Tab khác: --gid=<id>  (mặc định 470002712 — tab "Bản sao của THÁNG 12")
// =====================================================

const L = require('./e2e-lib');
const { weekOf } = require('../src/table-options');
const { weekRanges, parseYearMonth, MAX_WEEK, ANH_TABLE_RE } = require('../src/week-labels');
const { monthKeyOfTitle } = require('../src/month-tab');

const NOTE_WEEK = L.TEST_MARKER + ' tuan';
const NOTE_ANH = L.TEST_MARKER + ' tien chi';
const AMOUNT = 11111;

const isWhite = bg => !!bg && Math.abs((bg.red || 0) - 1) < 0.05 &&
  Math.abs((bg.green || 0) - 1) < 0.05 && Math.abs((bg.blue || 0) - 1) < 0.05;
const isBlack = bg => !!bg && (bg.red || 0) < 0.08 && (bg.green || 0) < 0.08 && (bg.blue || 0) < 0.08;

(async () => {
  L.requireYes();
  const GID = L.targetGid();
  const app = require('../server');
  const sheets = app.getSheetsClient();
  const SID = process.env.SPREADSHEET_ID;

  const meta = await app.getSpreadsheetMeta(sheets, { fresh: true });
  const sheet = meta.find(m => m.sheetId === GID);
  if (!sheet) throw new Error('Không tìm thấy tab gid ' + GID);
  const TITLE = sheet.title;
  console.log('Tab test:', TITLE, `(${GID})`);

  // Ngày test nằm trong tuần 2 của đúng tháng tab (thay vì hardcode 7/12).
  const monthKey = monthKeyOfTitle(TITLE);
  const ym = monthKey ? parseYearMonth(monthKey) : null;
  const ranges = ym ? weekRanges(ym.year, ym.month, MAX_WEEK) : [];
  const targetRange = ranges.find(r => r.week === 2) || ranges[0] || null;
  const targetWeek = targetRange ? targetRange.week : 0;
  const ENTRY_DATE = targetRange ? `${targetRange.fromDay}/${ym.month}/${ym.year}` : '7/12/2026';
  const [ed, em, ey] = ENTRY_DATE.split('/');
  const DATE_RE = new RegExp(`^0?${ed}/0?${em}/${ey} \\d{1,2}:\\d{2}`);

  const { base, close } = await L.startServer();
  const cookie = L.sessionCookie();

  const readRow = async (row) => (await sheets.spreadsheets.values.get({
    spreadsheetId: SID, range: `'${TITLE}'!A${row}:J${row}`
  })).data.values?.[0] || [];

  const bgRow = async (row1) => {
    const r = await sheets.spreadsheets.get({
      spreadsheetId: SID,
      ranges: [`'${TITLE}'!A${row1}:J${row1}`],
      includeGridData: true,
      fields: 'sheets(data(rowData(values(userEnteredFormat.backgroundColor))))'
    });
    const vals = ((r.data.sheets || [])[0] || {}).data?.[0]?.rowData?.[0]?.values || [];
    return vals.map(v => (v.userEnteredFormat && v.userEnteredFormat.backgroundColor) || null);
  };

  const logBefore = await L.logRowCount();
  const tokens = [];                       // hoàn tác nếu test dừng giữa chừng

  try {
    // --- T1: ghi vào bảng tuần ---
    const before = await L.api(base, cookie, 'GET', `/api/tables?sheetId=${GID}`);
    const tables = before.json.tables || [];
    const weekTable = tables.find(t => weekOf(t) === targetWeek) ||
      tables.filter(t => weekOf(t) > 0).sort((a, b) => weekOf(b) - weekOf(a))[0];
    const anhTable = tables.find(t =>
      ANH_TABLE_RE.test(app.normalizeCell(`${t.key || ''} ${t.label || ''}`)));
    const WEEK_KEY = weekTable && weekTable.key;
    const ANH_KEY = anhTable && anhTable.key;
    L.check('T1.0 nhận diện bảng tuần', !!weekTable, weekTable ? `header ${weekTable.headerRow + 1} (${WEEK_KEY})` : 'không thấy');
    if (!weekTable) throw new Error('Không thấy bảng tuần');
    if (!anhTable) throw new Error('Không thấy bảng TIỀN CHI CỦA ANH');

    let prevYellow = null;
    for (let r = weekTable.headerRow + 2; r <= weekTable.lastDataRow + 2; r++) {
      if ((await bgRow(r)).some(b => app.isHighlightColor(b))) { prevYellow = r; break; }
    }

    const t1 = await L.api(base, cookie, 'POST', '/api/submit-expense', {
      sheetId: GID, tableKey: WEEK_KEY, date: ENTRY_DATE, note: NOTE_WEEK, amount: AMOUNT
    });
    L.check('T1.1 ghi khoản chi thành công', t1.status === 200 && t1.json?.success === true,
      `status ${t1.status} ${t1.json?.error || ''}`);
    const row1 = t1.json?.insertedRow;
    const mode1 = t1.json?.mode;
    if (t1.json?.undoToken) tokens.push(t1.json.undoToken);
    L.check('T1.2 trả về undoToken', !!t1.json?.undoToken, `mode=${mode1} row=${row1}`);

    if (row1) {
      const vals = await readRow(row1);
      L.check('T1.3 cột NGÀY có ngày + giờ', DATE_RE.test(String(vals[0] || '')),
        JSON.stringify(vals.slice(0, 7)));
      L.check('T1.4 nội dung đúng cột', String(vals[5] || '') === NOTE_WEEK, `F=${vals[5]}`);
      L.check('T1.5 tiền đúng cột "Tiền chi"', String(vals[6] || '') === String(AMOUNT), `G=${vals[6]}`);

      const bgs = await bgRow(row1);
      L.check('T1.6 dòng mới được tô vàng', bgs.some(b => app.isHighlightColor(b)));

      if (prevYellow && prevYellow !== row1) {
        const pb = await bgRow(prevYellow);
        L.check('T1.7 dòng vàng cũ thành TRẮNG (không đen)',
          !pb.some(b => isBlack(b)) && pb.some(b => isWhite(b)), `dòng ${prevYellow}`);
      }
    }

    // --- T2: hoàn tác ---
    if (t1.json?.undoToken) {
      const t2 = await L.api(base, cookie, 'POST', '/api/undo', { token: t1.json.undoToken });
      const j = t2.json || {};
      L.check('T2.1 hoàn tác thành công', t2.status === 200 && j.success === true, j.error || '');
      L.check('T2.2 trả về dòng đã xử lý (toast không undefined)',
        j.clearedRow === row1 || j.deletedRow === row1,
        JSON.stringify({ clearedRow: j.clearedRow, deletedRow: j.deletedRow }));
      tokens.pop();

      if (row1) {
        const vals = await readRow(row1);
        if (mode1 === 'insert') {
          L.check('T2.3 dòng test đã bị xoá (mode insert)',
            !String(vals[5] || '').includes(L.TEST_MARKER));
        } else {
          L.check('T2.3 dữ liệu app ghi đã xoá',
            !String(vals[0] || '').trim() && !String(vals[5] || '').trim() && !String(vals[6] || '').trim());
        }
        L.check('T2.4 nền dòng sau hoàn tác không đen', !(await bgRow(row1)).some(b => isBlack(b)));
      }
    }

    // --- T3: bảng TIỀN CHI CỦA ANH (không để tiền đè cột ngày) ---
    const t3 = await L.api(base, cookie, 'POST', '/api/submit-expense', {
      sheetId: GID, tableKey: ANH_KEY, date: ENTRY_DATE, note: NOTE_ANH, amount: 22222
    });
    L.check('T3.1 ghi vào bảng TIỀN CHI CỦA ANH', t3.status === 200 && t3.json?.success === true,
      `status ${t3.status} ${t3.json?.error || ''}`);
    const row3 = t3.json?.insertedRow;
    if (t3.json?.undoToken) tokens.push(t3.json.undoToken);

    if (row3) {
      const vals = await readRow(row3);
      L.check('T3.2 cột A vẫn là NGÀY (không bị tiền đè)',
        DATE_RE.test(String(vals[0] || '')), `A=${vals[0]}`);
      L.check('T3.3 tiền vào cột "Đã chi" (B)',
        String(vals[1] || '').replace(/[^0-9]/g, '') === '22222', `B=${vals[1]}`);
      L.check('T3.4 ghi chú vào cột D', String(vals[3] || '') === NOTE_ANH, `D=${vals[3]}`);

      if (t3.json?.undoToken) {
        const u3 = await L.api(base, cookie, 'POST', '/api/undo', { token: t3.json.undoToken });
        L.check('T3.5 hoàn tác bảng TIỀN CHI', u3.status === 200 && u3.json?.success === true);
        tokens.pop();
      }
    }

    // --- T4: cookie hỏng không làm chết trang ---
    const bad = await fetch(base + '/', { headers: { Cookie: 'vet_session=%' } });
    L.check('T4.1 cookie hỏng → trang vẫn 200', bad.status === 200, `status ${bad.status}`);

    // --- T5: service worker đã tăng cache ---
    const sw = await (await fetch(base + '/sw.js')).text();
    const m = sw.match(/vet-v\d+/);
    L.check('T5.1 có version service worker', !!m, m ? m[0] : '(không thấy)');
  } finally {
    // Dọn: hoàn tác các token còn treo + xoá giá trị test còn sót + dọn nhật ký
    for (const token of tokens.reverse()) {
      try { await L.api(base, cookie, 'POST', '/api/undo', { token }); } catch (e) {}
    }
    const leftover = await L.clearTestRows(GID, TITLE, L.TEST_MARKER);
    const logCleaned = await L.cleanupLog(logBefore, L.TEST_MARKER, TITLE);
    L.check('T6.1 dọn dữ liệu test', true,
      `xoá giá trị ${leftover} ô, ${logCleaned} dòng nhật ký`);
    await close();
  }

  process.exit(L.summary('E2E GHI/HOÀN TÁC') ? 1 : 0);
})().catch(e => { console.error('\n❌ Lỗi:', e.message, '\n'); process.exit(2); });
