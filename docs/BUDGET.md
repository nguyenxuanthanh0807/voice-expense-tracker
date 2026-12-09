# Ngân sách tháng + cảnh báo

Trang `/stats` có card **“🎯 Ngân sách tháng”** khi đã cấu hình ngân sách.

## Cấu hình

Thêm biến môi trường (Vercel → Settings → Environment Variables):

```env
MONTHLY_BUDGET=3000000
```

- Đơn vị: **VND**.
- Bỏ trống → không hiện card, không ảnh hưởng gì khác.
- Hiện áp dụng **một mức cho mọi tháng**; xem tháng cũ sẽ so với cùng mức đó.
- Chỉ đọc — không ghi/đổi gì trên Sheet.

## Hiển thị

- Đã chi / ngân sách.
- Thanh tiến độ: xanh (<80%), vàng (≥80%), đỏ (vượt).
- Còn lại, số ngày còn lại, gợi ý chi/ngày.
- Dự kiến cuối tháng theo nhịp chi hiện tại (chỉ tháng đang chạy).

## Gợi ý tự động

Khi có ngân sách, mục “Gợi ý cho bạn” thêm một cảnh báo ưu tiên:

- **Đã vượt ngân sách** (đỏ).
- **Sắp chạm ngân sách** (≥80%).
- **Dự kiến vượt ngân sách** theo nhịp chi.
- **Trong tầm ngân sách** (xanh).

## Giới hạn hiện tại

- Chưa đặt riêng từng tháng; mọi tháng dùng chung `MONTHLY_BUDGET`.
- Muốn ngân sách riêng theo tháng: có thể bổ sung sau bằng tab `CẤU HÌNH`
  (không đổi cấu trúc `THÁNG 12`).

## Kiểm tra

```bash
npm test
npm run check:size
```

Test liên quan: `test/budget.test.js`, `test/insights.test.js`,
`test/routes-api.test.js`.
