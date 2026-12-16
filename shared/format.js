// =====================================================
// FORMAT (shared) — định dạng số kiểu Việt Nam
// MODULE DÙNG CHUNG: server require('../shared/format'), browser window.MoneyFormat
// Hàm thuần, không I/O.
// =====================================================
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.MoneyFormat = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const fmt = new Intl.NumberFormat('vi-VN');

  /** 125000 → "125.000" */
  function formatNumber(n) {
    return fmt.format(Number(n) || 0);
  }

  /** 50000 → "50.000 đ" (null/undefined → "") */
  function formatVND(n) {
    if (!n && n !== 0) return '';
    return fmt.format(n) + ' đ';
  }

  return { formatNumber, formatVND };
});
