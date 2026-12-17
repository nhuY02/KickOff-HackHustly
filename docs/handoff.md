## 17/12 — B1–B3

Chạy theo README từ thư mục gốc. PostgreSQL 16 dùng cổng 55432 trên máy thử. GET /health trả ok. GET /api/competitions trả items gồm 8 cuộc giả lập sau hai lần seed. Có 3 hồ sơ mẫu minh, lan, newbie. Hai test qua.

Frontend có thể thử danh mục công khai. Các API đăng nhập, chấm điểm, câu hỏi và case study chưa có. Tiếp theo là B4–B7.

## Backend (Codex) — 17/12/2026

B1–B7 đã triển khai. B8 đã có phiên, phân quyền, giới hạn, tích hợp Model Armor và Docker local. Chủ dự án phụ trách deploy công khai. Chưa có cấu hình Google để xác minh thật. Xem README để chạy. Đã qua 17 test và thử hai phiên HTTP với PostgreSQL. GitHub, Gemini, Model Armor dùng phản hồi giả lập trong test.

### Phối hợp F6

- Đủ 13 endpoint theo mục 8. API ở http://localhost:8000/api, CORS cho http://localhost:5173 với credentials. File .env cục bộ đã đặt VITE_USE_MOCK=false, cần khởi động lại Vite. Không đổi hợp đồng.
- Mỗi lần đăng nhập tạo phiên mới. Hồ sơ ban đầu là dữ liệu giả lập. Khi chưa đồng ý, CV, GitHub, events và tạo case study trả 403. Chỉ gửi sự kiện khi đã đồng ý. Đưa thông tin về việc gửi bằng chứng case study cho Google vào bước xin phép trước khi bật Gemini.
- Đọc header X-Case-Mode khi POST /me/case-studies. Với template, cần hiển thị nhãn dùng mẫu dự phòng. Với gemini, chỉ nhận câu đã soát. Khi không còn câu nào, đề nghị người dùng bổ sung nguồn.
- Kỹ năng có trích dẫn trong /me/skills. Nguồn riêng của case study nằm trong DB của phiên, JSON chỉ có evidence_ids. Cần người duyệt mở rộng mục 8 nếu UI muốn truy vấn nguyên văn riêng cho case study.
- Đã kiểm tra tác giả commit liên kết với username. Chưa có OAuth. Chỉ repo đã quét mới cấp bằng chứng GitHub. Chưa kiểm thử trình duyệt với API thật, thuộc F6.
