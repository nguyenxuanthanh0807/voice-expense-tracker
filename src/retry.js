// =====================================================
// RETRY — thử lại lời gọi Google API khi lỗi tạm thời
//
// Nguyên tắc an toàn:
//  - CHỈ thử lại thao tác lặp lại được (đọc, ghi đè cùng giá trị, định dạng).
//  - KHÔNG thử lại insertDimension / deleteDimension / append: thử lại sẽ
//    chèn/xoá/nhân đôi dòng → hỏng dữ liệu.
// =====================================================

const RETRYABLE_STATUS = new Set([429, 500, 502, 503, 504]);
const RETRYABLE_ERRNO = new Set([
  'ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNREFUSED', 'EPIPE'
]);

// Mỗi lời gọi Google có timeout riêng: request treo không được giữ function
// tới khi Vercel cắt (maxDuration 30s). Đọc thử lại 3 lần, ghi 2 lần để tổng
// thời gian của cả đường ghi vẫn nằm dưới ngưỡng.
const DEFAULT_REQUEST_TIMEOUT_MS = 8000;
const READ_ATTEMPTS = 3;
const WRITE_ATTEMPTS = 2;

/** Timeout mỗi lời gọi Google (ms) — đọc env GOOGLE_TIMEOUT_MS, mặc định 8000 */
function requestTimeoutMs(env = process.env) {
  const n = Number(env && env.GOOGLE_TIMEOUT_MS);
  return Number.isFinite(n) && n >= 500 ? n : DEFAULT_REQUEST_TIMEOUT_MS;
}

/** Request options cho gaxios (timeout nằm ở đây, KHÔNG nằm trong params) */
function withRequestTimeout(options, ms) {
  if (options && options.timeout != null) return options;
  return { ...(options || {}), timeout: ms == null ? requestTimeoutMs() : ms };
}

/** Lỗi này có nên thử lại không? */
function isRetryable(err) {
  if (!err) return false;
  const status = typeof err.code === 'number'
    ? err.code
    : (err.response && err.response.status);
  if (RETRYABLE_STATUS.has(status)) return true;
  if (RETRYABLE_ERRNO.has(err.code)) return true;
  const msg = String(err.message || '');
  return /rate limit|quota|backend error|timeout|socket hang up|temporar/i.test(msg);
}

/**
 * Chạy fn(), lỗi tạm thời thì thử lại với backoff + jitter.
 * @param {Function} fn  hàm async
 * @param {object} opts  { attempts=3, baseDelayMs=300 }
 */
async function withRetry(fn, opts = {}) {
  const attempts = Math.max(1, opts.attempts || 3);
  const base = opts.baseDelayMs == null ? 300 : opts.baseDelayMs;
  let lastErr;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (i === attempts - 1 || !isRetryable(err)) throw err;
      const delay = base * Math.pow(3, i) + Math.floor(Math.random() * 120);
      await new Promise(r => setTimeout(r, delay));
    }
  }
  throw lastErr;
}

/** Request trong batchUpdate KHÔNG được phép thử lại */
const UNSAFE_REQUESTS = [
  'insertDimension', 'deleteDimension', 'appendCells', 'appendDimension',
  'insertRange', 'deleteRange', 'moveDimension',
  // Tạo/xoá tab/bảng: retry sau khi thành công dễ tạo trùng / báo lỗi sai
  'addSheet', 'duplicateSheet', 'deleteSheet', 'addTable'
];

/** Bọc client Sheets: tự retry các lời gọi an toàn, giữ nguyên lời gọi nguy hiểm */
function wrapSheetsClient(client) {
  const values = {
    get: (p, o) => withRetry(
      () => client.spreadsheets.values.get(p, withRequestTimeout(o)),
      { attempts: READ_ATTEMPTS }),
    batchGet: (p, o) => withRetry(
      () => client.spreadsheets.values.batchGet(p, withRequestTimeout(o)),
      { attempts: READ_ATTEMPTS }),
    update: (p, o) => withRetry(
      () => client.spreadsheets.values.update(p, withRequestTimeout(o)),
      { attempts: WRITE_ATTEMPTS }),
    batchUpdate: (p, o) => withRetry(
      () => client.spreadsheets.values.batchUpdate(p, withRequestTimeout(o)),
      { attempts: WRITE_ATTEMPTS }),
    batchClear: (p, o) => withRetry(
      () => client.spreadsheets.values.batchClear(p, withRequestTimeout(o)),
      { attempts: WRITE_ATTEMPTS }),
    // append có thể nhân đôi dòng nếu thử lại → không retry (vẫn có timeout)
    append: (p, o) => client.spreadsheets.values.append(p, withRequestTimeout(o))
  };

  return {
    spreadsheets: {
      get: (p, o) => withRetry(
        () => client.spreadsheets.get(p, withRequestTimeout(o)),
        { attempts: READ_ATTEMPTS }),
      batchUpdate: (p, o) => {
        const reqs = (p && p.requestBody && p.requestBody.requests) || [];
        const unsafe = reqs.some(r => UNSAFE_REQUESTS.some(k => r && r[k]));
        const run = () => client.spreadsheets.batchUpdate(p, withRequestTimeout(o));
        return unsafe ? run() : withRetry(run, { attempts: WRITE_ATTEMPTS });
      },
      values
    }
  };
}

module.exports = {
  isRetryable, withRetry, wrapSheetsClient, UNSAFE_REQUESTS,
  requestTimeoutMs, withRequestTimeout, DEFAULT_REQUEST_TIMEOUT_MS,
  READ_ATTEMPTS, WRITE_ATTEMPTS
};
