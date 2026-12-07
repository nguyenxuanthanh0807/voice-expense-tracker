// =====================================================
// LOCK — hàng đợi theo khoá để 2 request cùng bảng chạy tuần tự
//
// Lưu ý: chỉ có tác dụng trong 1 tiến trình. Vercel chạy nhiều instance
// nên lớp bảo vệ chính vẫn là bước "đọc lại dòng đích trước khi ghi"
// trong insertRowInTable.
// =====================================================

const queues = new Map();

/**
 * Chạy fn() sau khi các việc cùng `key` phía trước đã xong.
 * Trả về promise của chính fn() (lỗi vẫn nổi lên cho caller).
 */
function withLock(key, fn) {
  const k = String(key || '');
  const prev = queues.get(k) || Promise.resolve();
  const run = prev.then(() => fn());
  const tail = run.catch(() => {});     // giữ chuỗi không bị unhandled rejection
  queues.set(k, tail);
  tail.then(() => {
    if (queues.get(k) === tail) queues.delete(k);
  });
  return run;
}

/** Số khoá đang có trong hàng đợi (dùng cho test) */
function pendingKeys() {
  return queues.size;
}

module.exports = { withLock, pendingKeys };
