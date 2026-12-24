# Hướng dẫn cho AI: triển khai website Temp Mail

Bạn đang giúp chủ project đưa website temp mail này lên Cloudflare.
Trả lời bằng tiếng Việt, làm từng bước, kiểm tra kết quả rồi mới sang bước tiếp.

## Mục tiêu
Người dùng mở web, nhận một địa chỉ email ngẫu nhiên, xem thư và copy OTP.
Thư tự xoá sau TTL_MINUTES phút (mặc định 60). Không cần nút xoá thư.

## Cấu trúc
- `src/index.js`: nhận thư (email), API (fetch), tự xoá (scheduled)
- `public/index.html`: giao diện
- `schema.sql`: bảng D1
- `wrangler.toml`: cấu hình

## Trước khi làm, hỏi chủ project
1. Tên miền là gì? Đã thêm vào Cloudflare chưa?
2. Tên miền có đang dùng email khác (Google Workspace, v.v.) không?
   Nếu có, DỪNG: bật Email Routing sẽ đụng bản ghi MX và làm gián đoạn email đó.
3. Muốn giữ thư bao lâu?

## Các bước
1. Kiểm tra Node.js (bản LTS mới), chạy `npm install postal-mime` và `npm install -D wrangler`.
2. `npx wrangler login` (chủ project tự đăng nhập trên trình duyệt).
3. `npx wrangler d1 create tempmail`, dán `database_id` vào `wrangler.toml`.
4. Sửa `DOMAIN` và `TTL_MINUTES` trong `wrangler.toml`.
5. Thử trên máy: copy `.dev.vars.example` thành `.dev.vars`, chạy
   `npm run db:local` rồi `npm run dev`.
6. `npm run db:remote`, sau đó `npm run deploy`.
7. `npx wrangler secret put SECRET` (chuỗi ngẫu nhiên tối thiểu 32 ký tự).
8. Chủ project làm trên dashboard Cloudflare: tên miền > Email Routing > bật >
   Catch-all > Send to a Worker > `tempmail`.
9. Gắn tên miền cho web: Worker `tempmail` > Settings > Domains & Routes > Add Custom Domain.
10. Kiểm tra: mở web, gửi thư từ Gmail tới địa chỉ hiển thị, thư phải hiện trong khoảng 1 phút.
    Nếu không, xem `npx wrangler tail` và Activity log của Email Routing.

Giao diện dashboard có thể đã đổi: tra tài liệu developers.cloudflare.com nếu không khớp.

## Quy tắc
- Không đưa SECRET hoặc API token vào code hay git.
- Giữ kiểm tra token ở `/api/inbox`, không cho đọc thư chỉ bằng `?email=`.
- Giữ `sandbox=""` trên iframe và dùng `textContent` cho dữ liệu từ email.

## Nâng cấp (chỉ làm khi được yêu cầu)
Giới hạn tần suất API, nhiều tên miền, giao diện tối, file đính kèm.
