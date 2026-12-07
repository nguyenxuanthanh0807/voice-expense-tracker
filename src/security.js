// =====================================================
// SECURITY — header bảo mật + kiểm tra Origin (chống CSRF)
// Hàm thuần để test được; middleware được gắn trong server.js
// =====================================================

/**
 * CSP đang ở chế độ CHẶN THẬT.
 * Chỉ cho phép: file của app, Google Sign-In (accounts.google.com + gstatic),
 * ảnh https (avatar), micro của chính app.
 * Nếu Google Sign-In bị chặn → đổi tên header thành
 * 'Content-Security-Policy-Report-Only' để tạm tắt chặn.
 */
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://accounts.google.com https://*.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://accounts.google.com https://*.gstatic.com",
  "img-src 'self' data: https:",
  "connect-src 'self' https://accounts.google.com",
  "frame-src https://accounts.google.com",
  "font-src 'self' data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'"
].join('; ');

/** Bộ header an toàn cho mọi response */
function securityHeaders(isHttps) {
  const h = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // App cần micro (Web Speech) nhưng không cần camera/định vị
    'Permissions-Policy': 'geolocation=(), camera=(), microphone=(self)',
    'Content-Security-Policy': CSP
  };
  if (isHttps) h['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return h;
}

/**
 * Request có đến từ chính site không?
 * - Có Origin  → host phải khớp
 * - Không có Origin (curl, app cũ) → kiểm tra Referer nếu có
 * - Không có cả hai → cho qua (không phải trình duyệt gửi cross-site)
 */
function isSameOrigin({ origin, referer, host }) {
  const h = String(host || '').toLowerCase();
  if (!h) return false;
  const hostOf = (u) => {
    try { return new URL(u).host.toLowerCase(); } catch (e) { return null; }
  };
  if (origin) return hostOf(origin) === h;
  if (referer) return hostOf(referer) === h;
  return true;
}

module.exports = { securityHeaders, isSameOrigin, isHttps, CSP };

/** Request này chạy trên HTTPS? (Vercel luôn set x-forwarded-proto) */
function isHttps(req) {
  return req.secure || String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
}
