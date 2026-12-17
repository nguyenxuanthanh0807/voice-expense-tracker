// =====================================================
// NET — gọi fetch có timeout (dùng chung browser + test)
// Tránh nút bị treo mãi khi mạng chậm / máy chủ không phản hồi.
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.NetFetch = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const DEFAULT_TIMEOUT_MS = 15000;
  const TIMEOUT_MESSAGE = 'Máy chủ phản hồi quá lâu. Kiểm tra mạng rồi thử lại.';

  function isAbortError(e) {
    return !!(e && (e.name === 'AbortError' || /abort/i.test(String(e.message || ''))));
  }

  /**
   * fetch(url, options) nhưng tự huỷ sau `timeoutMs`.
   * Hết giờ → ném Error có code='TIMEOUT' và message tiếng Việt.
   */
  async function fetchWithTimeout(url, options, timeoutMs) {
    const opts = options || {};
    const ms = Number(timeoutMs) > 0 ? Number(timeoutMs) : DEFAULT_TIMEOUT_MS;
    const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    try {
      const merged = ctrl ? Object.assign({}, opts, { signal: ctrl.signal }) : opts;
      return await fetch(url, merged);
    } catch (e) {
      if (ctrl && isAbortError(e)) {
        const err = new Error(TIMEOUT_MESSAGE);
        err.code = 'TIMEOUT';
        throw err;
      }
      throw e;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  return { fetchWithTimeout, isAbortError, DEFAULT_TIMEOUT_MS, TIMEOUT_MESSAGE };
});
