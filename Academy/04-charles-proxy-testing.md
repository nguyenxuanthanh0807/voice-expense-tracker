# 04 — Charles Proxy Testing

> 🟢 Trạng thái: ĐANG MỞ (cycle 4/6 — Academy) · Bắt đầu 23/11/2026

## Mục tiêu học tập
- [ ] Bắt/giải mã traffic HTTP(S) bằng Charles Proxy
- [ ] Cấu hình SSL proxying Host `*` / Port `443` để decrypt toàn bộ HTTPS
- [ ] Cài + trust root certificate trên Windows 11 và iPhone 15
- [ ] Lưu session `.chls` / `.chlz` sạch, đúng traffic website đang test
- [ ] Blur PII trong cả 3 attachment (screenshot, video, log)

## Ghi chú từ Academy (Charles logs — khi cycle yêu cầu)
- Log phải **giải mã hết** (decrypt), chỉ truy cập test website khi bắt log
- Root certificate phải cài đúng trên máy + mobile (sai sẽ thấy `<unknown>`)
- Cấu hình SSL: host `*` port `443`
- Sau khi reproduce → File → **Save Session** → upload `.chls` / `.chlsz`
- URL test phải hiện trong log; bắt log trên đúng device reproduce bug

## Ghi chú từ overview (cycle Booking.com)
- **Test URL:** https://www.booking.com/
- **3 attachment bắt buộc:** screenshot highlight (.jpg/.png) + screen recording (.mp4, không tạp âm) + Charles log (.chls/.chlz)
- Lỗi **chỉ thấy trong Charles log**, user thường không thấy → **KHÔNG report**
- Không report field validation / accessibility / usability / security
- Tối đa **3 bug**, cần **1 bug approved + 1 test case approved** để pass
- Không hoàn tất booking / không thêm payment method / không dùng Google Translate
- Title PC: `Windows 11 - Area - Issue` · Mobile: `iPhone 15 - Area - Issue` (≤ 50 ký tự)

## Setup nhanh
Xem checklist chi tiết: `../cycles/booking-charles-proxy-2026-11/charles-setup.md`

## FAQ
- **Log có lock icon?** → SSL Proxy Settings thiếu Host `*` / Port `443`
- **Red cross?** → root cert chưa trust → cài lại + restart Charles và browser
- **Mobile không có mạng sau khi set proxy?** → `Proxy > Access Control Settings` thêm IP iPhone
- **Lẫn traffic PC khi test mobile?** → tắt Windows Proxy trong Charles
- **File quá lớn?** → clear log ngay trước khi reproduce, stop recording rồi Save Session
