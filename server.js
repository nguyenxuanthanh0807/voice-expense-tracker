// =====================================================
// VOICE EXPENSE TRACKER — SERVER
// Ghi âm thu chi bằng giọng nói → Google Sheets
// Không cần login: server tự xác thực bằng Service Account
// =====================================================

require('dotenv').config();
const express = require('express');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

// ---------- Module nội bộ ----------
const {
  SPREADSHEET_ID, SHEET_GID, HIGHLIGHT_COLOR, NO_FILL_COLOR, isHighlightColor,
  OWNER_EMAILS, APP_VERSION
} = require('./src/config');
const { securityHeaders, isSameOrigin, isHttps } = require('./src/security');
const { apiErrorBody } = require('./src/http-error');
const {
  getSheetsClient, getServiceAccountEmail, invalidateMetaCache,
  getSpreadsheetMeta, listSheets, resolveSheetTitle, readAllValues
} = require('./src/sheets-client');
const { signUndo, verifyUndo, rowFingerprint } = require('./src/undo');
const {
  normalizeEmail, isActiveStatus, findUser, getUsers, invalidateUsersCache, ensureUsersSheet
} = require('./src/users');
const { appendLog, readLog, ensureLogSheet } = require('./src/log');
const { insertRowInTable } = require('./src/writer');
const { formatDateColumn, ensureDateTimeColumn } = require('./src/format');
const {
  signSession, verifySession, parseCookies, setSessionCookie, clearSessionCookie,
  verifyGoogleCredential, authContext, authRequired, requireLogin
} = require('./src/auth');
const {
  allowTranscribe, resetTranscribeLimit, TRANSCRIBE_LIMIT, sttErrorMessage, STT_ENABLED,
  MAX_TRACKED_USERS, sweepTranscribeLog, transcribeLogSize
} = require('./src/stt');

// ---------- Thời gian + bảng + tiện ích ----------
const {
  getTimeVN, getTodayVN, getYesterdayVN, getNowVN, getTimeWithSecondsVN, getTimestampVN,
  withTime, serialToVN, DATE_ONLY_FORMAT, DATE_TIME_FORMAT, pickDateFormat, vnNowMs,
  normalizeDateKey
} = require('./src/time');
const {
  normalizeCell, isDateCell, isAmountCell, isHeaderRemnant, isTotalRow,
  isTableHeaderRow, detectTables, buildTable, colLetter, isSystemSheet, isReadOnlySheet, isBackupSheet,
  formatVND, buildNoteText, buildRowValues, findRecentDuplicate, parseVNTime, parseMoneyCell
} = require('./src/tables');
const {
  isValidMonth, parseDateParts, currentMonthVN, summarizeMonth
} = require('./src/stats');

// ---------- Middleware ----------
app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.locals.appVersion = APP_VERSION;
app.use(express.static(path.join(__dirname, 'public')));
app.use('/shared', express.static(path.join(__dirname, 'shared')));
app.get('/favicon.ico', (req, res) => res.redirect(301, '/icons/icon-192.png'));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ---------- Header bảo mật (CSP đang Report-Only, xem src/security.js) ----------
app.use((req, res, next) => {
  const h = securityHeaders(isHttps(req));
  Object.keys(h).forEach(k => res.setHeader(k, h[k]));
  next();
});

// ---------- Request id (truy vết log) ----------
app.use((req, res, next) => {
  req.id = crypto.randomBytes(3).toString('hex');
  res.setHeader('X-Request-Id', req.id);
  next();
});



/** Lấy các IP LAN để mở app từ điện thoại */
function lanAddresses() {
  const out = [];
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name] || []) {
      if (net.family === 'IPv4' && !net.internal) out.push(net.address);
    }
  }
  return out;
}

app.use(authContext);

// ---------- Chống CSRF: request ghi phải đến từ chính site ----------
app.use((req, res, next) => {
  if (!req.path.startsWith('/api/')) return next();
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const ok = isSameOrigin({
    origin: req.get('origin'),
    referer: req.get('referer'),
    host: req.get('host')
  });
  if (!ok) {
    return res.status(403).json({ error: 'Yêu cầu không đến từ app (Origin không hợp lệ).' });
  }
  next();
});

// ---------- Routes ----------
require('./src/routes/pages')(app);
require('./src/routes/health')(app);
require('./src/routes/auth')(app);
require('./src/routes/stt')(app);
require('./src/routes/advice')(app);
require('./src/routes/goals')(app);
require('./src/routes/payer')(app);
require('./src/routes/category')(app);
require('./src/routes/sheets')(app);
require('./src/routes/share')(app);
require('./src/routes/catalog')(app);
require('./src/routes/submit')(app);
require('./src/routes/edit')(app);
require('./src/routes/clear')(app);
require('./src/routes/api')(app);

// ---------- Bắt lỗi cuối cùng ----------
// Lỗi không được route nào xử lý → trả lời gọn, không lộ stack trace cho khách
app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  const isApi = req.originalUrl.startsWith('/api/');

  // Body quá lớn (vd ghi âm > 1MB) → 413, không phải lỗi máy chủ
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    console.warn(`Payload quá lớn [${req.id || '-'}]:`, req.method, req.originalUrl);
    const msg = 'Dữ liệu gửi lên quá lớn (tối đa 1MB). Thử ngắn hơn rồi gửi lại.';
    if (isApi) return res.status(413).json({ error: msg, requestId: req.id || null });
    return res.status(413).type('text/plain; charset=utf-8').send(msg);
  }

  console.error(`Unhandled error [${req.id || '-'}]:`, req.method, req.originalUrl, err && err.message);
  const detail = process.env.NODE_ENV === 'production'
    ? 'Lỗi máy chủ, thử lại sau.'
    : (err && err.message) || 'Lỗi máy chủ.';
  if (isApi) return res.status(500).json(apiErrorBody(req, 'Lỗi máy chủ, thử lại sau.', err));
  res.status(500).type('text/plain; charset=utf-8').send('Có lỗi xảy ra: ' + detail);
});

// ---------- Start ----------
if (require.main === module) {
  app.listen(PORT, '0.0.0.0', () => {
    const email = getServiceAccountEmail();
    const ips = lanAddresses();

    console.log(`\n🎤 Voice Expense Tracker đang chạy`);
    console.log(`   Máy tính : http://localhost:${PORT}`);
    if (ips.length > 0) {
      ips.forEach(ip => console.log(`   Điện thoại (cùng WiFi): http://${ip}:${PORT}`));
      console.log(`   ⚠️  Micro trên điện thoại cần HTTPS — dùng nút "Gõ tay" hoặc tunnel HTTPS`);
    }
    console.log(`\n📊 Spreadsheet: ${SPREADSHEET_ID} (gid ${SHEET_GID})`);
    if (email) {
      console.log(`🔐 Service Account: ${email}`);
      console.log(`   → Nhớ share Google Sheet cho email này (quyền Editor)\n`);
    } else {
      console.log(`⚠️  Chưa có credentials.json → app vẫn mở được nhưng chưa ghi được vào Sheet`);
      console.log(`   → Xem SERVICE-ACCOUNT-SETUP.md để cấu hình\n`);
    }
  });
}

// ---------- Exports ----------
// Gắn helper vào chính Express app để:
//  - Vercel nhận đây là handler (module.exports là function)
//  - scripts/ vẫn destructure được: const { detectTables } = require('../server')
Object.assign(app, {
  detectTables,
  buildTable,
  buildRowValues,
  buildNoteText,
  insertRowInTable,
  readAllValues,
  resolveSheetTitle,
  listSheets,
  getSpreadsheetMeta,
  getSheetsClient,
  colLetter,
  formatVND,
  getTodayVN,
  getTimeVN,
  getTimeWithSecondsVN,
  getNowVN,
  withTime,
  serialToVN,
  pickDateFormat,
  formatDateColumn,
  ensureDateTimeColumn,
  isHighlightColor,
  HIGHLIGHT_COLOR,
  NO_FILL_COLOR,
  isSystemSheet,
  isReadOnlySheet,
  isBackupSheet,
  findRecentDuplicate,
  parseVNTime,
  parseMoneyCell,
  normalizeCell,
  normalizeEmail,
  normalizeDateKey,
  signSession,
  verifySession,
  parseCookies,
  findUser,
  isActiveStatus,
  OWNER_EMAILS,
  isHttps,
  getUsers,
  invalidateUsersCache,
  appendLog,
  readLog,
  ensureLogSheet,
  ensureUsersSheet,
  getTimestampVN,
  allowTranscribe,
  resetTranscribeLimit,
  TRANSCRIBE_LIMIT,
  MAX_TRACKED_USERS,
  sweepTranscribeLog,
  transcribeLogSize,
  sttErrorMessage,
  STT_ENABLED,
  isDateCell,
  isAmountCell,
  isHeaderRemnant,
  isTotalRow,
  isTableHeaderRow,
  signUndo,
  verifyUndo,
  rowFingerprint,
  isValidMonth,
  parseDateParts,
  currentMonthVN,
  summarizeMonth
});

module.exports = app;
