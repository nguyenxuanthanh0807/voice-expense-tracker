// =====================================================
// HTTP-ERROR — body lỗi API thống nhất
//
//  - Luôn có `error` (hiển thị cho người dùng) + `requestId` (khớp header
//    X-Request-Id để tra log).
//  - `detail` (lỗi gốc từ Google) CHỈ trả ở môi trường không phải production,
//    tránh lộ range/tab/chi tiết hạ tầng ra ngoài.
// =====================================================

/**
 * @param {object} req  request Express (có req.id do middleware gắn)
 * @param {string} message  thông báo thân thiện
 * @param {Error}  [err]    lỗi gốc (chỉ dùng để log/chi tiết ở dev)
 */
function apiErrorBody(req, message, err) {
  const body = { error: message };
  if (req && req.id) body.requestId = req.id;
  if (process.env.NODE_ENV !== 'production' && err && err.message) {
    body.detail = err.message;
  }
  return body;
}

module.exports = { apiErrorBody };
