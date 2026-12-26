# Bài học: GymBro Web

Mỗi mục: Lỗi → Nguyên nhân → Quy tắc.

## UI / Giáo Án HLV
- **Nút trong buổi tập không bấm được (v2.41.0, sửa ở v2.41.1)** → Các `.coach-plan-panel` xếp chồng cùng một ô grid; `hidden="until-found"` không phải `display:none` nên panel ẩn vẫn còn khung, đè lên panel đang mở và chặn click → Panel ẩn kiểu này phải có `pointer-events:none` (`assets/style.css`, có test trong `tests/coach-plan-ui.test.mjs`).

## Kiểm tra trước khi deploy
- **Deploy UI bị hỏng dù `npm test` đạt hết** → Test chỉ so chuỗi HTML, ảnh chụp chỉ cho thấy giao diện; không có bước nào bấm thật → UI có nút hoặc form: chạy app trong trình duyệt và bấm từng nút ở cỡ desktop và mobile trước khi push.
- **Bỏ qua bấm thử vì trang cần đăng nhập Google** → Tưởng không test được nếu thiếu tài khoản thật → Dùng Playwright `page.route` giả lập `firebase-app.js`, `firebase-auth.js` và API `gymbro-api`; chặn mọi request ra ngoài để không đụng dữ liệu thật. Click bằng chuột thật của Playwright, không dùng `element.click()` vì cách đó bỏ qua lớp đè.
