# Tab du lịch (DU LỊCH ĐÀ LẠT)

Tab mới nằm trong file Sheet hiện tại, dùng được cả **app ghi giọng nói** và **Sheet ghi tay**.

> **Mẫu gốc:** 2 tab `DU LỊCH ĐÀ LẠT` + `TỔNG KẾT ĐÀ LẠT` là khuôn mẫu cho mọi sổ du lịch
> mới. Không xoá/đổi tên 2 tab này; muốn đổi layout/danh sách nhóm thì sửa trực tiếp
> trên ĐÀ LẠT rồi các sổ tạo sau sẽ giống theo. Khi tạo sổ mới, app nhân bản 2 tab gốc
> rồi xoá dữ liệu chuyến cũ (tên chuyến, ngày, tiền góp, ngân sách, plan, khoản chi).

## Cấu trúc

### Tab `DU LỊCH ĐÀ LẠT`

| Ngày | Nội dung | Tiền chi | Ai chi | Nhóm | Chi tiết |
|---|---|---|---|---|---|

- **Ngày/Nội dung/Tiền chi**: app tự ghi khi nói.
- **Ai chi**: checkbox — **tích = Anh trả, bỏ trống = Em trả**.
- **Nhóm**: chọn từ danh sách: Ăn uống, Di chuyển, Lưu trú, Vé & tour, Mua sắm, Y tế, Thuê xe.
- **Chi tiết**: ghi chú thêm.

### Tab `TỔNG KẾT ĐÀ LẠT` (chỉ đọc với app)

- Ngày đi / ngày về: bấm vào ô để chỉnh.
- Quỹ chuyến đi: Anh góp, Em góp, **Quỹ góp**, Tổng quỹ = tổng 3 khoản.
- Chi tiêu (cột D:E): Ngân sách dự kiến, Đã chi, Còn lại, Còn so ngân sách, % đã dùng.
- **THEO NHÓM**: `Nhóm | Dự kiến | Thực tế | Chênh lệch | Kiểm tra`.
  - Cột **Dự kiến**: lấy từ cột Dự kiến của bảng KẾ HOẠCH CHI TIẾT (`SUMIF` theo Nhóm).
  - Cột **Thực tế**: tự tính từ tab dữ liệu.
  - Cột **Chênh lệch** = **Dự kiến − Thực tế**: dương = còn dư, âm = vượt dự kiến.
  - Dòng **Tổng cộng**: tổng dự kiến, tổng thực tế (= Đã chi), chênh lệch.
  - Cột **Kiểm tra** báo `✓ Khớp` / `⚠ N khoản chưa phân nhóm (số tiền)` / `⚠ Dự kiến còn/vượt`.
- **KẾ HOẠCH CHI TIẾT** (cột H–O, từ dòng 3):
  `Ngày | Giờ | Hoạt động | Địa điểm | Nhóm | Dự kiến | Ai trả | Ghi chú`.
  - Cột **Dự kiến** của bảng THEO NHÓM là `=SUMIF(Nhóm)` trỏ vào bảng này — sửa plan là số dự kiến tự đổi.
  - Dòng **Tổng plan** cộng cả bảng; ô kiểm tra báo `✓ Đã cộng đủ vào THEO NHÓM`
    hoặc `⚠ Lệch …` khi có dòng chưa chọn Nhóm.
  - **Nhóm** lấy đúng danh sách của bảng THEO NHÓM, **Ai trả** chọn `Anh`/`Em` (dropdown).
- **CHƯA PHÂN NHÓM**: bảng nhỏ liệt kê `Ngày | Nội dung | Số tiền` các khoản chưa chọn Nhóm.
- **THEO NGƯỜI**: Anh/Em theo **Thực tế**; dòng tổng check với **Đã chi**.
- Trên app, dòng chưa chọn Nhóm được tô cam.
- App **không ghi** vào tab này.

## Cách dùng

1. Mở link:
   `https://voice-expense-tracker-murex.vercel.app/dashboard?sheetId=1226073559`
2. Chọn bảng `Chi phí` nếu app chưa tự chọn.
3. Ghi bằng giọng nói như bình thường.
4. Tích **Ai chi** nếu Anh trả; bỏ trống là Em trả.
5. Chọn **Nhóm** sau khi ghi (app chưa tự phân nhóm).

## Chọn nhóm trên app

- Khi bảng có cột **Nhóm**, form nhập hiện thêm ô **Nhóm** để chọn trước khi ghi.
- App **tự gợi ý Nhóm** theo từ khoá trong nội dung (vd "cơm tấm" → Ăn uống, "đổ xăng" → Di chuyển, "khách sạn" → Lưu trú, "thuê xe máy" → Thuê xe, "vé vào cổng" → Vé & tour, "mua quần áo" → Mua sắm, "mua thuốc" → Y tế) — khách vẫn đổi lại được trước khi ghi.
- Trong bảng **Lịch sử**, cột **Nhóm** là dropdown; đổi là ghi thẳng vào Sheet.
- Danh sách nhóm lấy theo mẫu du lịch: Ăn uống, Di chuyển, Lưu trú, Vé & tour, Mua sắm, Y tế, Thuê xe.

## Lưu ý

- **Không đổi tên 2 tab** sau khi tạo: công thức tab tổng kết đang trỏ theo tên tab.
- **Không xoá dòng** trong tab dữ liệu; muốn bỏ dữ liệu thì xoá giá trị ô.
- Chuyến cũ chưa có bảng kế hoạch / chưa đúng layout Đà Lạt thì chạy
  `node scripts/migrate-travel-sheet.js --name "<tên chuyến>"` (xem trước),
  backup 2 tab rồi thêm `--yes` để chuyển sang layout mới (giữ dữ liệu cũ).
- Thêm dòng tay: kéo ô checkbox `Ai chi` xuống để có checkbox cho dòng mới.
- App tự chèn dòng mới khi hết dòng trống; công thức tổng kết tự cập nhật.
- Khi tạo sổ du lịch mới, app tự đặt **vùng bảo vệ** (Protect ranges) cho tiêu đề/công thức
  của cả tab dữ liệu và tab `TỔNG KẾT` (whitelist: Service Account + owner). Sổ cũ thiếu bảo vệ:
  `npm run protect:ranges -- --sheet "TỔNG KẾT <tên>"` (xem trước) rồi thêm `--yes`.

## Tạo chuyến mới

**Trong app (owner/admin):**

1. Mở dashboard.
2. Bấm **“+ Tạo sổ”** cạnh ô chọn Sheet.
3. Chọn mẫu **Du lịch**, nhập tên chuyến (vd `ĐÀ NẴNG`).
4. App nhân bản 2 tab gốc ĐÀ LẠT, xoá dữ liệu cũ và tự chuyển sang tab mới.

Hoặc dùng script:

```bash
npm run create:trip -- --name "ĐÀ NẴNG"
npm run create:trip -- --name "ĐÀ NẴNG" --yes
```

Script in ra gid + link để gửi khách.

## Chia sẻ chuyến cho người khác (chỉ thấy sổ đó)

1. Bấm **`+ Tạo sổ`** → chọn mẫu **Du lịch** → nhập tên khác sổ đang có
   (vd `ĐÀ LẠT 2`, `ĐÀ NẴNG`) → app tạo 2 tab trống.
2. Trên sổ vừa tạo, bấm **`Chia sẻ`** cạnh ô chọn Sheet → nhập Gmail + tên bạn →
   **Tạo link chia sẻ** → **Copy link** gửi bạn.
3. Bạn đăng nhập Google đúng email đó → chỉ thấy `DU LỊCH <tên>` và
   `TỔNG KẾT <tên>` (chỉ đọc) của sổ này, không thấy sổ Đà Lạt của khách hay tab khác.
4. Thu hồi: mở **`Chia sẻ`** trên sổ đó → bấm **Thu hồi** cạnh email.
