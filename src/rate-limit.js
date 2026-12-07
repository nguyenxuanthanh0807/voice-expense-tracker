// =====================================================
// RATE-LIMIT — giới hạn số lần gọi theo key (in-memory)
//
// BEST-EFFORT theo từng instance: Vercel chạy nhiều instance nên giới hạn
// thật vẫn là quota của nhà cung cấp (Google/Cloudflare).
// Có dọn key hết hạn + chặn kích thước Map để không phình bộ nhớ.
// =====================================================

/**
 * @param {object} opts { limit, windowMs, maxKeys }
 * @returns {{ allow:Function, reset:Function, size:Function, limit:number, windowMs:number }}
 */
function createLimiter(opts = {}) {
  const limit = Math.max(1, Number(opts.limit) || 20);
  const windowMs = Math.max(1000, Number(opts.windowMs) || 60 * 1000);
  const maxKeys = Math.max(10, Number(opts.maxKeys) || 5000);
  const hits = new Map();                       // key -> [timestamp]

  function sweep(now) {
    for (const [key, arr] of hits) {
      const alive = arr.filter(t => now - t < windowMs);
      if (alive.length === 0) hits.delete(key);
      else hits.set(key, alive);
    }
  }

  /** true = còn lượt; false = vượt giới hạn */
  function allow(key, now) {
    const t = now == null ? Date.now() : now;
    const k = String(key == null ? '' : key) || 'unknown';
    const arr = (hits.get(k) || []).filter(ts => t - ts < windowMs);

    if (arr.length >= limit) {
      hits.set(k, arr);
      return false;
    }
    arr.push(t);
    hits.set(k, arr);

    // Chặn Map phình: dọn key hết hạn, vẫn nhiều thì bỏ key cũ nhất (giữ key hiện tại)
    if (hits.size > maxKeys) {
      sweep(t);
      if (hits.size > maxKeys) {
        for (const old of [...hits.keys()]) {
          if (hits.size <= maxKeys) break;
          if (old !== k) hits.delete(old);
        }
      }
    }
    return true;
  }

  function reset(key) {
    if (key == null) hits.clear();
    else hits.delete(String(key));
  }

  return { allow, reset, size: () => hits.size, limit, windowMs };
}

/** IP client sau proxy (Vercel set x-forwarded-for) */
function clientIp(req) {
  const xff = String((req.headers && req.headers['x-forwarded-for']) || '')
    .split(',')[0].trim();
  return xff || (req && req.ip) || 'unknown';
}

/** Middleware trả 429 khi vượt giới hạn */
function rateLimit(limiter, keyFn, message) {
  return function (req, res, next) {
    const key = keyFn ? keyFn(req) : clientIp(req);
    if (limiter.allow(key)) return next();
    res.status(429).json({
      error: message || 'Quá nhiều yêu cầu, thử lại sau ít phút.'
    });
  };
}

module.exports = { createLimiter, clientIp, rateLimit };
