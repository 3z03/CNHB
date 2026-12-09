# CNHB — Cổng thông tin nhà trường

Ứng dụng web cổng thông tin điện tử nhà trường đầy đủ máy chủ Node.js + cơ sở dữ liệu SQLite tích hợp sẵn (`node:sqlite`, không cần cài thư viện ngoài, không lỗi biên dịch native).

## Tính năng chính

- **Tài khoản Khách tự động (tự tạo cho người lần đầu truy cập):**
  - Tự tạo phiên **Khách** (`khach_...`, cookie `HttpOnly`) khi khách truy cập lần đầu sau khi hệ thống đã có Admin.
  - Khách chỉ được xem:
    - `/` và `/thong-tin`: Bảng tin nhà trường (đăng tối đa 3 ảnh/bài, tự nén sắc nét, ghim bài, lọc chuyên mục).
    - `/tuyen-sinh`: Thông tin tuyển sinh + **Bảng điểm trúng tuyển theo từng lớp**, tự động xếp hạng và vinh danh **🏆 Thủ khoa (hạng 1)** và **🥈 Á khoa (hạng 2)**.
    - `/thoi-khoa-bieu`: Thời khoá biểu các lớp (7 ngày × 10 tiết) kèm **khung giờ bắt đầu/kết thúc từng tiết học** (Admin/Mod chỉnh sửa trực tiếp trên web). Không xem được tab Giáo viên.
    - `/giao-vien` & `/noi-quy`: Giới thiệu giáo viên và biểu điểm nội quy công khai.

- **Nội bộ (chặn hoàn toàn tài khoản Khách — `403 Forbidden`):**
  - `/tra-cuu-hoc-sinh`: **Tra cứu hồ sơ học sinh** — chỉ **chính học sinh đó, Giáo viên, Mod và Admin** mới xem được hồ sơ. Khi bấm vào một học sinh sẽ hiển thị: **Ảnh đại diện**, **Lớp học**, **Đội tuyển đang học tập**, **Câu lạc bộ đang tham gia (kèm vai trò trong CLB)**, **Thành tích**, và bảng **Điểm Giữa kỳ 1, Cuối kỳ 1, Giữa kỳ 2, Cuối kỳ 2 + Hạnh kiểm cả 3 năm học (Lớp 10, 11, 12)**.
  - `/tai-lieu`: Kho tài liệu chia 2 phân khu riêng biệt:
    - **Tài liệu của Giáo viên**: chỉ tài khoản có vai trò `giao_vien` mới thấy.
    - **Tài liệu Học sinh**: chỉ tài khoản có vai trò `hoc_sinh` mới thấy.
    - Chỉ `giao_vien` mới được tải tài liệu lên và **chỉ thuộc bộ môn phụ trách**. Hỗ trợ **Thích (Like)**, **Bình luận (Comment)**, và **chỉ chính người đăng mới được sửa tài liệu của mình** (không thể sửa tài liệu của người khác).
  - `/xep-hang-hoc-sinh`: **Xếp hạng học sinh theo Tuần & Tháng** dựa trên số lượng điểm 9–10 kiểm tra miệng, kiểm tra thường xuyên, giữa kỳ, cuối kỳ, giải HSG... và cho phép **tự tạo thêm/sửa/xoá yếu tố xếp hạng ngay trên web**.
  - `/vi-pham`: Quy trình 3 bước minh bạch (Sao đỏ chụp ảnh bắt buộc → Bí thư đúng lớp nhận theo UUID → QTV Đoàn trường xét duyệt & đổi quyết định kèm lịch sử thay đổi).
  - `/xep-hang`: Bảng xếp hạng & bảng điểm thi đua các lớp (100 điểm gốc − tổng điểm vi phạm đã duyệt), xuất `.csv`.
  - `/phan-cong-truc-tuan`: Phân công sao đỏ trực các lớp theo Khối 10/11/12, lọc tuần/lớp/sao đỏ, sao chép tuần gần nhất, tải Excel (`.csv`).
  - `/tai-khoan`: Đổi mật khẩu, xem/sao chép UUID, cấp lại mật khẩu theo phân cấp, đổi vai trò theo UUID, tạo/nhập nhanh tài khoản, và **tab Quản lý lớp học (chỉ Admin có quyền thêm hoặc xoá lớp học)**.

## Cách chạy & kiểm thử

Yêu cầu **Node.js 22.5 trở lên** (khuyến nghị Node.js 24 LTS):

```bash
npm start
```

Chạy toàn bộ 20 nhóm kiểm thử tự động (API, phân quyền & bảo mật):

```bash
npm test
```

## Đẩy lên GitHub & Triển khai công khai

Xem tệp [render.yaml](render.yaml) để triển khai nhanh trên Render.com (đã gắn sẵn ổ đĩa `/var/data` lưu `school.db` và `uploads/`), hoặc chạy trên VPS với `HTTPS=1 PORT=3000 DATA_DIR=/var/lib/cnhb-portal pm2 start server.js` sau Caddy/Nginx có SSL cho tên miền `cnhb.edu.vn`.
