// =====================================================
// VOICE EXPENSE TRACKER - SERVER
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

// ---------- Middleware ----------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(cookieParser());

// ---------- Session + Passport ----------
app.use(session({
  secret: process.env.SESSION_SECRET || 'voice-expense-secret-change-me',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 24 * 60 * 60 * 1000 } // 24h
}));

app.use(passport.initialize());
app.use(passport.session());

passport.use(new GoogleStrategy({
    clientID: process.env.GOOGLE_CLIENT_ID,
    clientSecret: process.env.GOOGLE_CLIENT_SECRET,
    callbackURL: `${process.env.BASE_URL || 'http://localhost:3000'}/auth/google/callback`
  },
  (accessToken, refreshToken, profile, cb) => {
    return cb(null, profile);
  }
));

passport.serializeUser((user, cb) => cb(null, user));
passport.deserializeUser((user, cb) => cb(null, user));

// ---------- Helper: Get authenticated sheets instance ----------
function getAuth(profile) {
  const oauth2Client = new google.auth.OAuth2(
    process.env.GOOGLE_CLIENT_ID,
    process.env.GOOGLE_CLIENT_SECRET,
    `${process.env.BASE_URL || 'http://localhost:3000'}/auth/google/callback`
  );
  oauth2Client.setCredentials({
    access_token: profile.accessToken,
    refresh_token: profile.refreshToken,
    token_type: 'Bearer'
  });
  return google.sheets({ version: 'v4', auth: oauth2Client });
}

// ---------- Routes ----------

// Home page
app.get('/', (req, res) => {
  if (req.user) {
    res.redirect('/dashboard');
  } else {
    res.render('login', { title: 'Voice Expense Tracker' });
  }
});

// Dashboard
app.get('/dashboard', ensureAuthenticated, async (req, res) => {
  try {
    const sheets = getAuth(req.user);
    // Lấy dữ liệu từ sheet để hiển thị
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: 'Nhân bản!A1:H20'
    });
    const rows = response.data.values || [];
    res.render('dashboard', {
      user: req.user,
      title: 'Dashboard',
      expenseData: rows,
      lastSheet: 'Nhân bản'
    });
  } catch (err) {
    console.error(err);
    res.render('dashboard', { user: req.user, title: 'Dashboard', expenseData: [], lastSheet: 'Nhân bản' });
  }
});

// Auth routes
app.get('/auth/google', passport.authenticate('google', { scope: ['openid', 'email', 'profile', 'https://www.googleapis.com/auth/spreadsheets'] }));
app.get('/auth/google/callback',
  passport.authenticate('google', { failureRedirect: '/' }),
  (req, res) => {
    // Store OAuth tokens in session for later API calls
    req.user.accessToken = req.tokens?.access_token || '';
    req.user.refreshToken = req.tokens?.refresh_token || '';
    res.redirect('/dashboard');
  }
);
app.get('/logout', (req, res) => {
  req.logout((err) => {
    if (err) console.error('Logout error:', err);
    req.session.destroy(() => res.redirect('/'));
  });
});

// Submit expense from voice parser
app.post('/api/submit-expense', ensureAuthenticated, async (req, res) => {
  try {
    const { date, category, amount, payer, note, tab } = req.body;

    if (!date && !category && !amount) {
      return res.status(400).json({ error: 'Thiếu dữ liệu cần điền!' });
    }

    const sheets = getAuth(req.user);

    // Parse amount: "50 nghìn", "50000", "năm mươi nghìn" → 50000
    const parsedAmount = parseVietnameseCurrency(amount || '');

    let result;
    switch(tab) {
      case 'expense_detail':
        result = await appendExpenseDetail(sheets, {
          date: date || getTodayVN(),
          amountEm: payer === 'em' ? parsedAmount : '',
          amountAnh: payer === 'anh' ? parsedAmount : '',
          category: category || note || '',
          note: note || category || ''
        });
        break;
      case 'income_tracking':
        result = await appendIncomeTracking(sheets, {
          date: date || getTodayVN(),
          actual: parsedAmount,
          expected: '',
          note: note || category || ''
        });
        break;
      default:
        result = await appendExpenseDetail(sheets, {
          date: date || getTodayVN(),
          amountEm: payer === 'em' ? parsedAmount : '',
          amountAnh: payer === 'anh' ? parsedAmount : '',
          category: category || note || '',
          note: note || category || ''
        });
    }

    res.json({ success: true, data: result });
  } catch (err) {
    console.error('Submit error:', err);
    res.status(500).json({ error: 'Lỗi khi ghi vào Google Sheet!', detail: err.message });
  }
});

// Get latest entries (for dashboard display)
app.get('/api/history/:tab', ensureAuthenticated, async (req, res) => {
  try {
    const sheets = getAuth(req.user);
    const rangeMap = {
      'expense_detail': 'Chi phí!A2:F50',
      'income_tracking': 'Nhân bản!A2:H30'
    };
    const response = await sheets.spreadsheets.values.get({
      spreadsheetId: SPREADSHEET_ID,
      range: rangeMap[req.params.tab] || 'Chi phí!A2:F50'
    });
    res.json({ rows: response.data.values || [] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------- Helpers ----------
function ensureAuthenticated(req, res, next) {
  if (req.isAuthenticated()) return next();
  res.redirect('/');
}

function parseVietnameseCurrency(str) {
  if (!str) return 0;
  // Remove "đ", space, thousands separator
  let cleaned = str.toString()
    .replace(/[đ\s.,]/g, '')
    .trim();
  // Handle Vietnamese words
  const wordMap = {
    'nghìn': 1000, 'triệu': 1000000, 'ngàn': 1000
  };
  for (const [word, value] of Object.entries(wordMap)) {
    if (cleaned.includes(word)) {
      const num = parseInt(cleaned.replace(word, '').trim()) || 1;
      return num * value;
    }
  }
  return parseInt(cleaned) || 0;
}

function getTodayVN() {
  const today = new Date();
  const d = today.getDate();
  const m = today.getMonth() + 1;
  return `${d}/${m}/${today.getFullYear()}`;
}

async function appendExpenseDetail(sheets, data) {
  const response = await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: 'Chi phí!A:F',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [
        [data.date || '', data.amountEm || '', data.amountAnh || '', '', '', data.note || data.category || '']
      ]
    }
  });
  return response.data;
}

async function appendIncomeTracking(sheets, data) {
  const response = await sheets.spreadsheets.values.append({
    spreadsheetId: SPREADSHEET_ID,
    range: 'Nhân bản!A:H',
    valueInputOption: 'USER_ENTERED',
    requestBody: {
      values: [
        [data.date || '', data.actual || '', data.expected || '', '', '', '', '', data.note || '']
      ]
    }
  });
  return response.data;
}

// ---------- Start Server ----------
app.listen(PORT, () => {
  console.log(`\n🎤 Voice Expense Tracker đang chạy tại: http://localhost:${PORT}`);
  console.log(`📊 Spreadsheet ID: ${SPREADSHEET_ID}\n`);
});
