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
    get: (p) => withRetry(() => client.spreadsheets.values.get(p)),
    batchGet: (p) => withRetry(() => client.spreadsheets.values.batchGet(p)),
    update: (p) => withRetry(() => client.spreadsheets.values.update(p)),
    batchUpdate: (p) => withRetry(() => client.spreadsheets.values.batchUpdate(p)),
    batchClear: (p) => withRetry(() => client.spreadsheets.values.batchClear(p)),
    // append có thể nhân đôi dòng nếu thử lại → không retry
    append: (p) => client.spreadsheets.values.append(p)
  };

  return {
    spreadsheets: {
      get: (p) => withRetry(() => client.spreadsheets.get(p)),
      batchUpdate: (p) => {
        const reqs = (p && p.requestBody && p.requestBody.requests) || [];
        const unsafe = reqs.some(r => UNSAFE_REQUESTS.some(k => r && r[k]));
        const run = () => client.spreadsheets.batchUpdate(p);
        return unsafe ? run() : withRetry(run);
      },
      values
    }
  };
}

module.exports = { isRetryable, withRetry, wrapSheetsClient, UNSAFE_REQUESTS };
