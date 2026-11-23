# Charles Proxy Setup & Log Capture - Booking.com Cycle

> Cycle này **bắt buộc** nộp log Charles Proxy (`.chls` / `.chlz`) thay cho device log.
> Log phải được **decrypt toàn bộ** và phải chứa traffic `www.booking.com`.
> Lỗi chỉ hiện trong log mà user thường không thấy → **KHÔNG được report**.

---

## 1. Chuẩn bị (làm 1 lần)

- [ ] Tắt VPN trên máy tính và điện thoại
- [ ] Thêm Charles vào exception của Firewall / Antivirus (không cần tắt AV)
- [ ] Cài **Charles Proxy 64-bit** (Windows 11 Home)
- [ ] Mở Charles → `Help > SSL Proxying > Install Charles Root Certificate`
      → **Trusted Root Certification Authorities** → Next → Finish
- [ ] Đóng Charles → **restart máy** → mở lại Charles
- [ ] `Proxy > Windows Proxy` = **ON** (khi test trên PC)
- [ ] `Proxy > SSL Proxy Settings` → **Enable SSL Proxying** → Add:
      - Host: `*`
      - Port: `443`
- [ ] Kiểm tra icon trong log: 🔵 blue circle / ⚡ lightning = **đã decrypt**;
      🔒 lock / ❌ red cross = **CHƯA decrypt** → cấu hình SSL sai

> Dùng **default profile**, không filter Include/Exclude trừ khi TTL yêu cầu.
> Nếu có filter cũ → `Proxy > Recording Settings` → xoá hết trước khi capture.

## 2. Cài certificate trên iPhone 15 (khi test mobile)

- [ ] Máy tính + iPhone **cùng một WiFi**, không VPN
- [ ] Charles: `Help > Local IP Address` → ghi lại IP (ví dụ `192.168.1.10`)
- [ ] `Proxy > Proxy Settings` → HTTP Proxy port = **8888**
- [ ] iPhone: `Settings > Wi-Fi > (i)` cạnh WiFi → `Configure Proxy > Manual`
      → Server = IP máy tính, Port = `8888`
- [ ] Safari mở `http://chls.pro/ssl` → Allow → cài profile
- [ ] `Settings > General > VPN & Device Management` → chọn Charles profile → Install
- [ ] `Settings > General > About > Certificate Trust Settings`
      → bật **Enable Full Trust for Root Certificates** cho Charles
- [ ] Trong Charles: **tắt Windows Proxy** để không lẫn traffic PC
- [ ] Lần đầu mở web trên iPhone → popup trên Charles → **Allow**

## 3. Quy trình capture cho MỖI bug report

1. [ ] Clear cache + cookies trên browser (và tắt ad-blocker)
2. [ ] Charles: bấm **broom icon** để xoá log cũ, đảm bảo recording **ON**
3. [ ] Bắt đầu **quay màn hình** (mic OFF, không tạp âm)
4. [ ] Reproduce bug **từ homepage** theo đúng steps sẽ ghi trong report
5. [ ] Reproduce thêm 2 lần nữa để xác nhận tỉ lệ (Every Time = 3/3)
6. [ ] Dừng quay → Charles: `File > Save Session` → lưu `.chls` / `.chlz`
7. [ ] Đặt tên file rõ ràng: `booking-bug01-<area>.chls`
8. [ ] Chụp screenshot → khoanh đỏ vùng lỗi
9. [ ] Blur PII ở **cả 3 file** (email, tên, SĐT, địa chỉ, ảnh đại diện, tên thiết bị)
10. [ ] Kiểm tra log: có `www.booking.com`, các entry đã decrypt, không lẫn traffic riêng tư

## 4. Checklist trước khi Save Session

- [ ] Log **chỉ** chứa traffic của phiên reproduce (không lẫn mail, Facebook, ngân hàng…)
- [ ] `www.booking.com` xuất hiện trong session
- [ ] Không còn entry 🔒 lock của booking.com
- [ ] Kích thước file hợp lý (log quá lớn → clear sớm hơn, reproduce gọn hơn)
- [ ] Nếu test mobile: đã tắt Windows Proxy trước khi capture
- [ ] Nếu test PC: Windows Proxy đang ON

## 5. Lỗi thường gặp

| Hiện tượng | Cách xử lý |
|-----------|-----------|
| Tất cả entry có 🔒 lock | SSL Proxy Settings thiếu `*` / `443` |
| ❌ red cross | Certificate chưa cài / chưa trust → cài lại root cert, restart |
| Mobile không vào được mạng sau khi set proxy | `Proxy > Access Control Settings > Add` IP của iPhone |
| Không thấy popup Allow | WiFi trên PC đặt **Public**, restart cả 2 thiết bị |
| "Your connection is not secure" | Advanced → Proceed; thử `chls.pro/ssl` không kèm `http://` |
| File log quá lớn | Clear log ngay trước khi reproduce, stop recording rồi Save |
| Lẫn traffic PC khi test mobile | Tắt Windows/macOS Proxy trong Charles |

## 6. Lưu ý về license

Charles dùng thử > 30 phút mỗi lần cần license theo EULA — tự chịu trách nhiệm tuân thủ.

---

**Tham khảo:** `../../Academy/guide-web-debugging-proxy.md`
**Created:** 2026-11-23
