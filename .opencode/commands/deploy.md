---
description: Deploy staging (mặc định); production chỉ khi được yêu cầu rõ
agent: build
---

Dùng skill `deploy-voice-expense` để thực hiện: $ARGUMENTS

Quy tắc bắt buộc:

- Yêu cầu **không** có "production", "lên prod", "đẩy master" → chỉ deploy **staging**.
- Trước khi push: `npm test` phải xanh, remote phải là `voice-expense-tracker.git`.
- Sau khi push: báo link Preview và những gì cần test tay.

Trạng thái hiện tại:

!`git status -sb`

!`git remote -v`
