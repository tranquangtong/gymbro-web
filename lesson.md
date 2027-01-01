# Bài học: GymBro Web

Mỗi mục: Lỗi → Nguyên nhân → Quy tắc.

## UI / Giáo Án HLV
- **Nút trong buổi tập không bấm được (v2.41.0, sửa ở v2.41.1)** → Các `.coach-plan-panel` xếp chồng cùng một ô grid; `hidden="until-found"` không phải `display:none` nên panel ẩn vẫn còn khung, đè lên panel đang mở và chặn click → Panel ẩn kiểu này phải có `pointer-events:none` (`assets/style.css`, có test trong `tests/coach-plan-ui.test.mjs`).

## Kiểm tra trước khi deploy
- **Deploy UI bị hỏng dù `npm test` đạt hết** → Test chỉ so chuỗi HTML, ảnh chụp chỉ cho thấy giao diện; không có bước nào bấm thật → UI có nút hoặc form: chạy app trong trình duyệt và bấm từng nút ở cỡ desktop và mobile trước khi push.
- **Bỏ qua bấm thử vì trang cần đăng nhập Google** → Tưởng không test được nếu thiếu tài khoản thật → Dùng Playwright `page.route` giả lập `firebase-app.js`, `firebase-auth.js` và API `gymbro-api`; chặn mọi request ra ngoài để không đụng dữ liệu thật. Click bằng chuột thật của Playwright, không dùng `element.click()` vì cách đó bỏ qua lớp đè.

## Nhận diện nhóm cơ
- **14 bài thường gặp (front raise, abductor, kettlebell swing…) bị xếp vào "Khác" (v2.42.0, sửa ở v2.42.1)** → `classifyExercise` chỉ nhận ít tên bài; lúc làm chỉ thử với danh sách có sẵn nên không thấy bài người dùng tự nhập → Khi đổi cách phân nhóm: thử cả tên bài thật người dùng hay nhập. "Khác" chỉ dành cho tên không thể nhận ra; gặp bài lạ thì tra cứu cơ chính rồi thêm luật trong `src/ui/dashboard.js` kèm test trong `tests/coach-days.test.mjs`.
