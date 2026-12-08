# Gợi ý chi tiêu (AI tuỳ chọn)

Trang `/stats` có card **“💡 Gợi ý cho bạn”**. Mặc định chỉ dùng **rule** — không gọi
mạng, không gửi dữ liệu ra ngoài.

## 1. Gợi ý rule (luôn chạy)

`src/insights.js` nhận kết quả `summarizeMonth()` và trả tối đa 5 gợi ý:

- Chi tăng/giảm so với tháng trước.
- Nội dung chiếm tỷ trọng lớn nhất.
- Tuần chi cao bất thường.
- Khoản nhỏ lặp lại nhiều lần.
- Một khoản chi lớn so với cả tháng.
- Chênh lệch Anh/Em.
- Nhịp chi tháng hiện tại (dự kiến cuối tháng).

Mọi con số do code tính. Hàm thuần, có test trong `test/insights.test.js`.

## 2. Lớp AI (tuỳ chọn)

`src/ai-advice.js` + `GET /api/advice` chỉ gọi LLM khi:

```env
AI_ADVICE_ENABLED=true
AI_API_KEY=...
# AI_BASE_URL=https://api.openai.com/v1   (OpenAI-compatible)
# AI_MODEL=gpt-4o-mini
```

Quy tắc an toàn:

- Chỉ gửi **số liệu tổng hợp**: tổng, số khoản, top nội dung, theo tuần, theo người.
  Không gửi email, tên, toàn bộ dòng thô.
- LLM chỉ viết lời khuyên; không được tự tính số.
- Ghi chú bị cắt ngắn 80 ký tự (chống prompt injection / dữ liệu quá dài).
- Timeout 8 giây; lỗi AI → vẫn trả gợi ý rule.
- Giới hạn 20 lần/giờ/người + cache 30 phút theo (tab, bảng, tháng, tổng, số khoản).
- Route **chỉ đọc**, không ghi gì vào Sheet.

## 3. Kiểm tra

```bash
npm test
npm run check:size
```

Muốn tắt hoàn toàn: để `AI_ADVICE_ENABLED=false` (mặc định).
