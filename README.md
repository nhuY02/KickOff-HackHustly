# Hustly Agent

Prototype độc lập mô phỏng hustlyspace cho HACK@HUSTLY 2026. Hồ sơ, cuộc thi và cơ hội thực tập trong data/ đều giả lập. Người dùng có thể tự cung cấp CV và cho phép đọc thông tin GitHub công khai.

## Luồng demo

1. Chọn Minh, Lan hoặc An. API trả kết quả trước, giải thích điểm theo kỹ năng và chọn tối đa ba câu hỏi thích ứng. Chỉ khi đồng ý mới có thể tải CV, quét GitHub, ghi tương tác và tạo bản nháp.
2. Nhập vai trò, kết quả, trải nghiệm sau thi. Nếu đã quét GitHub, có thể chọn URL kho đã quét. Backend đối chiếu nhận định với bằng chứng của phiên.
3. Sửa và duyệt case study để đưa vào portfolio. Nội dung sửa mang nguồn self. Mỗi lần đăng nhập tạo phiên riêng trong 24 giờ. Xóa dữ liệu sẽ xóa toàn bộ phiên hiện tại. Phiên hết hạn được dọn khi có đăng nhập mới.

## Chạy bằng Docker Desktop

Từ thư mục gốc trong PowerShell 7, tạo file cấu hình nếu chưa có.

```powershell
if (!(Test-Path .env)) {Copy-Item .env.example .env}
```

Điền SESSION_SECRET bằng chuỗi ngẫu nhiên riêng. Đặt VITE_USE_MOCK=false rồi khởi động lại Vite để kết nối API thật. Dùng localhost cho cả hai phía. Nếu 5432 bận, thêm POSTGRES_PORT=55432 và đổi localhost:5432 trong DATABASE_URL thành 127.0.0.1:55432. Máy thử đã dùng cấu hình này.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec -T api python -m unittest discover -s backend
```

Container tự nạp dữ liệu theo ID trước khi chạy. Mở [Swagger](http://localhost:8000/docs), [health](http://localhost:8000/health) hoặc [8 cuộc thi](http://localhost:8000/api/competitions). Cổng API và PostgreSQL chỉ mở trên loopback. Không chạy đồng thời server Python khác trên cổng 8000.

## Kiểm thử trên máy chủ Windows

Cần Python 3.11+. Lệnh cuối dùng hai phiên tạm với API Docker trên localhost và tự xóa khi kết thúc. Chạy với cấu hình demo không có khóa Gemini để tránh gọi dịch vụ ngoài.

```powershell
python -m venv backend/.venv
backend\.venv\Scripts\python.exe -m pip install -q -r backend/requirements.txt
backend\.venv\Scripts\python.exe -m unittest discover -s backend
backend\.venv\Scripts\python.exe -m backend.smoke
```

## Cấu trúc

- backend/main.py, db.py, inputs.py và security.py xử lý API, dữ liệu, phiên và giới hạn tần suất.
- backend/scoring.py tính điểm và Information Gain. evidence.py xử lý nguồn. studies.py tạo và kiểm chứng bản nháp.
- data/ chứa kỹ năng, hồ sơ, cuộc thi và các nhãn cơ hội giả lập trong opportunities.json.
- frontend/ chứa React và Vite. docs/handoff.md ghi các điểm cần phối hợp. Hợp đồng API nằm trong mục 8 của AGENTS.md.

## Biến môi trường

| Biến | Công dụng |
|---|---|
| APP_ENV, SESSION_SECRET | production yêu cầu khóa ít nhất 32 ký tự và cookie Secure qua HTTPS. Khi phát triển, khóa trống được thay bằng khóa tạm. |
| APP_PORT, FRONTEND_ORIGIN | Cổng ngoài và nguồn CORS chính xác. Cookie SameSite=Lax cần frontend và backend cùng site. |
| POSTGRES_USER, POSTGRES_PASSWORD, POSTGRES_DB, POSTGRES_PORT | PostgreSQL 16, cổng ngoài mặc định 5432. Chỉ dùng mật khẩu mẫu trên máy thử. |
| DATABASE_URL | URL khi chạy Python trên máy. Compose dùng địa chỉ db nội bộ. |
| MAX_QUESTIONS, MIN_INFO_GAIN, ANSWER_NOISE_EPSILON | Tối đa 3 câu, mặc định ngưỡng 0,1 bit và nhiễu 0,1. |
| RATE_LIMIT_PER_MINUTE | Số yêu cầu API mỗi IP trong 60 giây, bộ đếm riêng từng tiến trình. |
| GITHUB_TOKEN | Tùy chọn, chỉ dùng token đọc công khai. GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET và GITHUB_REDIRECT_URI dành cho OAuth sau này. |
| GEMINI_API_KEY, LLM_MODEL_WRITER, LLM_MODEL_CHECKER | Khóa và tên hai model do tài khoản hỗ trợ. Khi bật, đoạn bằng chứng của case study được gửi đi để viết và soát. |
| LLM_TIMEOUT_SECONDS, MAX_CLAIM_REVISIONS | Timeout từng lần gọi và tối đa hai lần sửa. EMBEDDING_MODEL dành cho giai đoạn sau. |
| MODEL_ARMOR_ENABLED, GOOGLE_CLOUD_PROJECT, MODEL_ARMOR_LOCATION | Bật kiểm tra đầu vào và đầu ra cho cả hai model. |
| MODEL_ARMOR_INPUT_TEMPLATE, MODEL_ARMOR_OUTPUT_TEMPLATE | ID template theo vùng cho prompt và phản hồi. |
| GOOGLE_APPLICATION_CREDENTIALS | Đường dẫn xác thực Google trong môi trường chạy. Nếu dùng file trong Docker, cần mount chỉ đọc riêng, ngoài image. Khi trống dùng thông tin xác thực mặc định. |
| VITE_API_BASE_URL, VITE_USE_MOCK | Cấu hình công khai của Vite, không chứa khóa. |

## Cách hiểu kết quả và giới hạn

- Lọc năm học và hạn trước khi xếp hạng. Điểm sẵn sàng chia đều theo kỹ năng, nhân hệ số nguồn 1 / 0,7 / 0,4 và mức 1 / 0,85 / 0,5 theo thứ tự từ cao xuống thấp. Thiếu bằng chứng vẫn là unknown.
- Điểm xếp hạng dùng 50% năng lực, 30% sở thích, 20% hành vi. Khi chưa có hành vi dùng 62,5% và 37,5%. Nếu áp dụng mục tiêu thì phần sở thích gồm 70% độ khớp thẻ và 30% phù hợp mục tiêu. Hành vi giảm một nửa sau 30 ngày. Trọng số chưa kiểm định. Điểm không phải xác suất thắng hoặc được nhận thực tập. Chưa đủ dữ liệu về mức cạnh tranh.
- CV chỉ là tự khai. Hỗ trợ TXT, Markdown UTF-8, PDF văn bản tối đa 2 MB, 12 trang. Trích theo từ khóa có thể bỏ sót. GitHub xét tối đa 5 kho công khai gần đây và 8 commit mỗi kho, đối chiếu tài khoản tác giả. Chưa xác minh người nhập tên sở hữu tài khoản qua OAuth.
- AI vẫn có thể sai. Model chọn và sắp xếp trích dẫn có nhãn, không tự cho điểm. Khi thiếu khóa hoặc gọi dịch vụ lỗi, API dùng mẫu cục bộ và trả header X-Case-Mode bằng template. Kết quả không qua soát sau hai lần sửa bị bỏ. Chưa xác thực dịch vụ Gemini và Model Armor trực tiếp bằng tài khoản thật.
- Bản Docker hiện chạy cục bộ cho demo. Chủ dự án phụ trách triển khai công khai. Không dùng dữ liệu nhạy cảm, mật khẩu mẫu hay chế độ development khi đưa lên mạng.
