# Phân quyền: khách chỉ dùng app, không quản lý Google Sheet

Mục tiêu: khách (non-tech) **không mở/sửa trực tiếp Google Sheet**; mọi thao tác ghi đi qua app.

## 1. Quyền trên Google Sheet (Google Drive → Chia sẻ)

| Thành phần | Quyền |
|---|---|
| Email admin/chủ sở hữu | **Owner** (hoặc Editor + được phép chia sẻ) |
| Email Service Account (`client_email` trong `credentials.json`) | **Editor** — chỉ để app/script ghi dữ liệu |
| Khách / người dùng khác | **Viewer** hoặc xoá khỏi danh sách — **không để Editor** |
| "Bất kỳ ai có liên kết" | **Hạn chế** (Restricted), hoặc tối đa Viewer |

- Tắt **"Người chỉnh sửa có thể thay đổi quyền và chia sẻ"** trong cài đặt nâng cao của Drive.
- Nếu file nằm trong Shared Drive: kiểm tra quyền thành viên ở cấp Drive.
- **Không** đặt Service Account làm Owner — chỉ cần Editor.
- App **không có chức năng xoá dòng/xoá tab**. Muốn bỏ dữ liệu thì xoá **giá trị ô** (không xoá dòng để tránh `#REF!`).

## 2. Quyền trong app (tab `Người Dùng` + env `OWNER_EMAIL`)

- `OWNER_EMAIL` (Vercel + `.env`, nhiều email cách nhau dấu phẩy): luôn là `owner`,
  không thể bị khoá bởi tab `Người Dùng`.
- Tab `Người Dùng`: `Email | Tên | Vai trò | Trạng thái | Ghi chú | Sổ được xem`
  - Khách: vai trò **`member`** (hoặc `editor`) — **không** đặt `admin`/`owner`.
  - Chỉ admin thật: `owner` / `admin`.
  - Cột F `Sổ được xem`: trống = xem tất cả sổ đang hiện (như trước); danh sách gid
    cách nhau dấu phẩy = chỉ xem đúng các tab đó; `-` = không xem sổ nào.
    Owner/admin luôn xem tất cả, không bị giới hạn bởi cột F.
  - **Điền đủ Vai trò + Trạng thái** cho mọi dòng có email: nếu để trống, app mặc định
    coi là `editor` + `hoạt động` (xem được tất cả sổ). `npm run health` cảnh báo các dòng
    thiếu Vai trò/Trạng thái.

### Chia sẻ riêng 1 sổ (không lộ các sổ khác)

1. Owner/admin tạo sổ mới bằng **`+ Tạo sổ`** (mẫu Du lịch/Trống, tên khác sổ đang có).
2. Trên sổ đó, bấm **`Chia sẻ`** → nhập Gmail bạn → **Tạo link chia sẻ** → **Copy link**.
   App tự thêm bạn vào `Người Dùng` (vai trò `member`) và ghi gid của sổ (tab dữ liệu +
   tab `TỔNG KẾT` cùng tên, nếu có) vào cột F.
3. Bạn mở link, đăng nhập Google đúng email đó → chỉ thấy đúng sổ được chia sẻ; mọi
   route đọc/ghi với `sheetId` khác trả **403**. Không cần share Google Sheet.
4. Thu hồi: mở **`Chia sẻ`** trên sổ đó → **Thu hồi** cạnh email (hoặc xoá gid trong cột F /
   đặt trạng thái `tạm dừng`). Có hiệu lực trong ~60 giây (cache danh sách người dùng).

| Việc | Ai được làm |
|---|---|
| Ghi chi tiêu, hoàn tác 5 phút, tích `Ai Chi`, đổi `Nhóm` | Người dùng đang hoạt động (chỉ trong sổ được phép) |
| Sửa khoản (nút bút chì) | Owner/admin: mọi dòng; member/editor: trong 30 phút |
| Tạo sổ mới (`+ Tạo sổ`) | Chỉ `owner` / `admin` |
| Chia sẻ / thu hồi sổ (`Chia sẻ`) | Chỉ `owner` / `admin` |
| Thêm/sửa/xoá mục tiêu | Chỉ `owner` / `admin` |
| Xem thống kê, lịch sử | Người dùng đã đăng nhập (chỉ sổ được phép) |

## 3. Nếu đặt Protect ranges (bảo vệ vùng) trong Sheet

Nếu bảo vệ cột công thức / dòng tổng / tab hệ thống:
- Thêm **email admin** và **email Service Account** vào danh sách được phép sửa vùng đó,
  hoặc chọn chế độ **"Show a warning"** — nếu không app/script sẽ ghi lỗi.
- Thử trên tab `Bản sao của THÁNG 12` trước, rồi chạy `npm run e2e -- --yes`.

## 4. Kiểm tra sau khi đổi quyền

1. Mở link Sheet bằng tài khoản khách → chỉ xem, không sửa/xoá/đổi tên tab được.
2. Đăng nhập app bằng tài khoản khách: ghi/hoàn tác/tích `Ai Chi` bình thường;
   không thấy `+ Tạo sổ`, không sửa được mục tiêu.
3. Chạy `npm run e2e -- --yes` trên tab test để chắc Service Account vẫn ghi được.
