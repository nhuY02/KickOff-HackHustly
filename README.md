# Hustly Agent

Prototype độc lập dùng dữ liệu giả lập, không kết nối hệ thống hustlyspace thật.

Luồng dự kiến gồm ba bước. Sinh viên đồng ý chia sẻ hồ sơ để xem cuộc thi phù hợp, phần thiếu và trả lời câu hỏi ngay trên kết quả. Sau thi, sinh viên kiểm tra bản nháp case study dựa trên vai trò, kết quả và bằng chứng GitHub. Portfolio chỉ hiển thị các bản đã duyệt.

Mốc 1 có danh mục công khai tại `GET /api/competitions` và kiểm tra tiến trình tại `GET /health`. Các tính năng cá nhân hóa thuộc mốc sau.

## Chạy trên Windows

Cần Python 3.11+, PowerShell 7 và Docker Desktop đang chạy. Từ thư mục gốc, tạo môi trường nếu chưa có.

```powershell
python -m venv backend/.venv
backend\.venv\Scripts\python.exe -m pip install -q -r backend/requirements.txt
if (!(Test-Path .env)) {Copy-Item .env.example .env}
```

Nếu cổng 5432 bận như máy thử, thêm `POSTGRES_PORT=55432` vào .env và đổi `localhost:5432` trong DATABASE_URL thành `127.0.0.1:55432`. Giữ trống các khóa API.

```powershell
docker compose up -d --wait
backend\.venv\Scripts\python.exe -m backend.seed
backend\.venv\Scripts\python.exe -m unittest backend.test_api
backend\.venv\Scripts\python.exe -m backend.main
```

Mở [danh sách cuộc thi](http://localhost:8000/api/competitions). Seed cập nhật theo ID, có thể chạy lại.

## Cấu trúc và cấu hình

backend/ chứa API, model, seed và test. data/ chứa từ điển kỹ năng, cuộc thi và hồ sơ mẫu. frontend/ dành cho giao diện. docs/ lưu bàn giao.

| Biến | Vai trò |
|---|---|
| APP_PORT, FRONTEND_ORIGIN | Cổng API và nguồn trình duyệt được phép |
| POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, POSTGRES_PORT | Cấu hình container và cổng máy chủ mặc định 5432 |
| DATABASE_URL | Chuỗi kết nối SQLAlchemy tương ứng |
| APP_ENV, SESSION_SECRET | Dành cho môi trường và phiên đăng nhập |
| GEMINI_API_KEY, LLM_*, EMBEDDING_MODEL, GITHUB_*, GOOGLE_*, MODEL_ARMOR_* | Dành cho tích hợp sau |
| MAX_QUESTIONS, MIN_INFO_GAIN, ANSWER_NOISE_EPSILON, MAX_CLAIM_REVISIONS, RATE_LIMIT_PER_MINUTE | Ngưỡng dự kiến cho hỏi đáp, soát và giới hạn tần suất |
| VITE_API_BASE_URL, VITE_USE_MOCK | Cấu hình công khai của giao diện |

## Giới hạn

CV là thông tin tự khai. Điểm không phải xác suất thắng. Trọng số chưa kiểm định và AI vẫn có thể sai. Chỉ dùng mật khẩu mẫu khi thử cục bộ.
