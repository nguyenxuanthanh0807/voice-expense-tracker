// =====================================================
// VOICE EXPENSE TRACKER — SERVER
// Ghi âm thu chi bằng giọng nói → Google Sheets
// =====================================================

require('dotenv').config();
const express = require('express');
const session = require('express-session');
const passport = require('passport');
const GoogleStrategy = require('passport-google-oauth20').Strategy;
const { google } = require('googleapis');
const path = require('path');
const cookieParser = require('cookie-parser');

const app = express();
const PORT = process.env.PORT || 3000;
const SPREADSHEET_ID = process.env.SPREADSHEET_ID;
const SHEET_GID = parseInt(process.env.SHEET_GID || '1194278633', 10);
const BASE_URL = process.env.BASE_URL || `http://localhost:${PORT}`;
const CALLBACK_URL = `${BASE_URL}/auth/google/callback`;

const SCOPES = [
  'openid',
  'email',
  'profile',
  'https://www.googleapis.com/auth/spreadsheets'
];

// ---------- Middleware ----------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ---------- Session + Passport ----------
app.use(session({
  secret: process.env.SESSION_SECRET || 'voice-expense-secret-change-me-please',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 7 * 24 * 60 * 60 * 1000 } // 7 days
}));

app.use(passport.initialize());
app.use(passport.session());

// ---------- Passport Google Strategy ----------
passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: CALLBACK_URL,
    accessType: 'offline',
    prompt: 'consent'
  },
  (accessToken, refreshToken, profile, cb) => {
    // Lưu token vào session để gọi Sheets API về sau
    const user = {
      id: profile.id,
      displayName: profile.displayName,
      email: profile.emails && profile.emails[0] ? profile.emails[0].value : '',
      picture: profile.photos && profile.photos[0] ? profile.photos[0].value : '',
      accessToken,
      refreshToken
    };
    return cb(null, user);
  }
));

passport.serializeUser((user, cb) => cb(null, user));
passport.deserializeUser((user, cb) => cb(null, user));

// ---------- Google Sheets client ----------
function getSheetsClient(user) {
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    CALLBACK_URL
  );
  oauth2Client.setCredentials({
    access_token: user.accessToken,
    refresh_token: user.refreshToken,
    token_type: 'Bearer'
  });
  // Google lib tự refresh khi access_token hết hạn (có refresh_token)
  return google.sheets({ version: 'v4', auth: oauth2Client });
}

// ---------- Resolve sheet title từ gid ----------
async function resolveSheetTitle(sheets) {
  const meta = await sheets.spreadsheets.get({
    spreadsheetId: SPREADSHEET_ID,
    fields: 'sheets.properties'
  });
  const sheetsArr = (meta.data.sheets || []).map(s => s.properties);
  const match = sheetsArr.find(p => p.sheetId === SHEET_GID);
  if (match) return match.title;
  // fallback: sheet đầu tiên
  if (sheetsArr.length > 0) return sheetsArr[0].title;
  throw new Error('Không tìm thấy sheet nào trong spreadsheet');
}

// ---------- Đọc toàn bộ values ----------
async function readAllValues(sheets, sheetTitle) {
  const res = await sheets.spreadsheets.values.get({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!A1:J300`
  });
  return res.data.values || [];
}

// ---------- Tìm khối bảng theo marker header ----------
const BLOCKS = {
  expense_detail: {
    marker: 'chi phí (em trả)',
    headerCols: ['NGÀY', 'Chi phí (em trả)', 'Chi phí (anh trả)', 'Tiền ứng (quỹ)', 'Đã phê duyệt', 'Ghi chú']
  },
  income_tracking: {
    marker: 'thu nhập (thực tế)',
    headerCols: ['Tháng', 'Thu nhập (thực tế)', 'Thu nhập (dự kiến)', 'Chênh lệch', 'Tiền quỹ sau mỗi tuần', 'Trạng thái', 'Ghi chú']
  }
};

function normalizeCell(v) {
  return (v == null ? '' : String(v)).toLowerCase().trim();
}

/**
 * Tìm header row + last data row của một khối.
 * @returns {{headerRow:number, lastDataRow:number}} (0-based index)
 */
function findBlock(rows, blockKey) {
  const block = BLOCKS[blockKey];
  if (!block) throw new Error('Block không hợp lệ: ' + blockKey);

  let headerRow = -1;
  for (let i = 0; i < rows.length; i++) {
    const rowText = (rows[i] || []).map(normalizeCell).join(' | ');
    if (rowText.includes(block.marker)) {
      headerRow = i;
      break;
    }
  }
  if (headerRow === -1) throw new Error(`Không tìm thấy bảng "${block.marker}" trong sheet`);

  // Quét từ header+1 tới khi gặp dòng trống đầu tiên hoặc header mới
  let lastDataRow = headerRow;
  for (let i = headerRow + 1; i < rows.length; i++) {
    const row = rows[i] || [];
    const rowText = row.map(normalizeCell).join(' | ').trim();
    const isHeader = /^ngày|^tháng/.test(rowText) && rowText.includes('|');
    const isEmpty = rowText.replace(/\|/g, '').trim() === '';
    if (isEmpty || isHeader) break;
    lastDataRow = i;
  }

  return { headerRow, lastDataRow };
}

// ---------- Chèn 1 dòng mới vào đúng khối ----------
async function insertRowInBlock(sheets, sheetTitle, blockKey, rowValues) {
  const rows = await readAllValues(sheets, sheetTitle);
  const { headerRow, lastDataRow } = findBlock(rows, blockKey);

  const insertAt = lastDataRow + 1; // 0-based index của dòng sẽ chèn

  // Chèn dimension row (batchUpdate) để không đè dữ liệu bên dưới
  await sheets.spreadsheets.batchUpdate({
    spreadsheetId: SPREADSHEET_ID,
    requestBody: {
      requests: [{
        insertDimension: {
          range: {
            sheetId: SHEET_GID,
            dimension: 'ROWS',
            startIndex: insertAt,
            endIndex: insertAt + 1
          },
          inheritFromBefore: true
        }
      }]
    }
  });

  // Ghi giá trị vào dòng vừa chèn (1-based)
  const rowNumber = insertAt + 1;
  const lastCol = String.fromCharCode(64 + rowValues.length); // A..Z
  await sheets.spreadsheets.values.update({
    spreadsheetId: SPREADSHEET_ID,
    range: `'${sheetTitle}'!A${rowNumber}:${lastCol}${rowNumber}`,
    valueInputOption: 'USER_ENTERED',
    requestBody: { values: [rowValues] }
  });

  return { insertedRow: rowNumber, blockKey, headerRow: headerRow + 1 };
}

// ---------- Helpers ----------
function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.redirect('/');
}

function getTodayVN() {
  const t = new Date();
  return `${t.getDate()}/${t.getMonth() + 1}/${t.getFullYear()}`;
}

/** Format số → "50.000 đ" (kiểu VN) */
function formatVND(num) {
  if (!num && num !== 0) return '';
  return new Intl.NumberFormat('vi-VN').format(num) + ' đ';
}

// ---------- Routes ----------

app.get('/', (req, res) => {
  if (req.isAuthenticated()) return res.redirect('/dashboard');
  res.render('login', { title: 'Voice Expense Tracker' });
});

app.get('/dashboard', ensureAuthenticated, async (req, res) => {
  let recent = [];
  let sheetTitle = 'Du Lịch';
  let warning = null;
  try {
    const sheets = getSheetsClient(req.user);
    sheetTitle = await resolveSheetTitle(sheets);
    const rows = await readAllValues(sheets, sheetTitle);
    // Lấy các dòng dữ liệu của bảng chi phí
    try {
      const { headerRow, lastDataRow } = findBlock(rows, 'expense_detail');
      for (let i = lastDataRow; i > headerRow && recent.length < 15; i--) {
        if ((rows[i] || []).some(c => String(c).trim() !== '')) {
          recent.push(rows[i]);
        }
      }
    } catch (e) {
      warning = e.message;
    }
  } catch (err) {
    console.error('Dashboard error:', err.message);
    warning = err.message;
  }

  res.render('dashboard', {
    user: req.user,
    title: 'Dashboard',
    sheetTitle,
    recent,
    warning
  });
});

// ---------- Auth ----------
app.get('/auth/google',
  passport.authenticate('google', {
    scope: SCOPES,
    accessType: 'offline',
    prompt: 'consent'
  })
);

app.get('/auth/google/callback',
  passport.authenticate('google', { failureRedirect: '/' }),
  (req, res) => res.redirect('/dashboard')
);

app.get('/logout', (req, res) => {
  req.logout(() => {
    req.session.destroy(() => res.redirect('/'));
  });
});

// ---------- API: ghi vào sheet ----------
app.post('/api/submit-expense', ensureAuthenticated, async (req, res) => {
  try {
    const { date, category, amount, payer, note, tab } = req.body;
    const amountNum = Number(amount) || 0;

    if (!amountNum && !category && !note) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const sheets = getSheetsClient(req.user);
    const sheetTitle = await resolveSheetTitle(sheets);

    let rowValues;
    let blockKey;

    if (tab === 'income_tracking') {
      blockKey = 'income_tracking';
      // Tháng | Thu nhập thực tế | Dự kiến | Chênh lệch | Tiền quỹ | Trạng thái | Ghi chú
      rowValues = [
        date || getTodayVN(),
        formatVND(amountNum),
        '',
        '',
        '',
        '',
        note || category || ''
      ];
    } else {
      blockKey = 'expense_detail';
      // NGÀY | Chi phí (em trả) | Chi phí (anh trả) | Tiền ứng (quỹ) | Đã phê duyệt | Ghi chú
      rowValues = [
        date || getTodayVN(),
        payer === 'em' ? formatVND(amountNum) : '',
        payer === 'anh' ? formatVND(amountNum) : '',
        '',
        payer === 'em' ? 'Em' : 'Anh',
        note || category || ''
      ];
    }

    const result = await insertRowInBlock(sheets, sheetTitle, blockKey, rowValues);
    res.json({ success: true, ...result, values: rowValues });
  } catch (err) {
    console.error('Submit error:', err);
    res.status(500).json({ error: 'Lỗi khi ghi vào Google Sheet!', detail: err.message });
  }
});

// ---------- API: đọc lịch sử ----------
app.get('/api/history/:tab', ensureAuthenticated, async (req, res) => {
  try {
    const sheets = getSheetsClient(req.user);
    const sheetTitle = await resolveSheetTitle(sheets);
    const rows = await readAllValues(sheets, sheetTitle);
    const blockKey = req.params.tab === 'income_tracking' ? 'income_tracking' : 'expense_detail';
    const { headerRow, lastDataRow } = findBlock(rows, blockKey);
    const data = [];
    for (let i = lastDataRow; i > headerRow; i--) {
      data.push(rows[i]);
    }
    res.json({ rows: data, sheetTitle });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Start ----------
app.listen(PORT, () => {
  console.log(`\n🎤 Voice Expense Tracker chạy tại: ${BASE_URL}`);
  console.log(`📊 Spreadsheet: ${SPREADSHEET_ID} (gid ${SHEET_GID})`);
  console.log(`🔑 OAuth callback: ${CALLBACK_URL}\n`);
});
