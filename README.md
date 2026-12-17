# Hustly Agent

Prototype độc lập mô phỏng hustlyspace cho HACK@HUSTLY 2026. Hồ sơ, cuộc thi và cơ hội thực tập trong data/ đều giả lập. Người dùng có thể tự cung cấp CV và cho phép đọc thông tin GitHub công khai.

## Chuyển sang hợp đồng agent

Mục 10 trong AGENTS.md quy định giao diện mới. Bảng hustly_profiles đã có ba bộ dữ liệu giả lập it, marketing và newbie. Không suy năm học từ ngày sinh. API đang phục vụ bản demo cũ trong khi chờ xác nhận B1b. Không dùng bản cũ để chạy luồng duyệt của agent.

Mọi yêu cầu mô hình từ mã nguồn mới đi qua backend/llm.py bằng OpenAI SDK trỏ đến Vilao. Bộ thử B1b chỉ đạt khi nhận được tool_calls gốc rồi đọc đúng mã ngẫu nhiên từ kết quả tool ở lượt tiếp theo. Mô phỏng thành công không chứng minh dịch vụ thật hỗ trợ giao thức. Hiện B1b chưa đạt. Không tự chuyển nhà cung cấp hoặc bắt đầu vòng lặp B2 khi chưa xác nhận.

## Luồng demo hiện tại

1. Chọn Minh, Lan hoặc An. API trả kết quả trước, giải thích điểm theo kỹ năng và chọn tối đa ba câu hỏi thích ứng. Chỉ khi đồng ý mới có thể tải CV, quét GitHub, ghi tương tác và tạo bản nháp.
2. Nhập vai trò, kết quả, trải nghiệm sau thi. Nếu đã quét GitHub, có thể chọn URL kho đã quét. Backend đối chiếu nhận định với bằng chứng của phiên.
3. Sửa và duyệt case study để đưa vào portfolio. Nội dung sửa mang nguồn self. Mỗi lần đăng nhập tạo phiên riêng tối đa 24 giờ. Xóa dữ liệu sẽ xóa toàn bộ phiên hiện tại. Phiên hết hạn được dọn khi có đăng nhập mới.

## Chạy bằng Docker Desktop

Từ thư mục gốc trong PowerShell 7, tạo file cấu hình nếu chưa có.

```powershell
if (!(Test-Path .env)) {Copy-Item .env.example .env}
```

Điền SESSION_SECRET bằng chuỗi ngẫu nhiên riêng. Dùng localhost cho cả hai phía. Mẫu cấu hình dùng POSTGRES_PORT=55432 và 127.0.0.1:55432 trong DATABASE_URL. Giữ chế độ mock cho giao diện agent cho đến khi API mới sẵn sàng.

```powershell
docker compose up -d --build --wait
docker compose ps
docker compose exec -T api python -m unittest discover -s backend
```

Container tự nạp dữ liệu theo ID trước khi chạy. Kiểm tra [trạng thái API](http://localhost:8000/health) hoặc [danh sách cuộc thi](http://localhost:8000/api/competitions). Cổng API và PostgreSQL chỉ mở trên loopback. Không chạy đồng thời server Python khác trên cổng 8000.

Swagger UI, ReDoc, OpenAPI JSON và trang chuyển hướng OAuth của Swagger đều tắt ở mọi môi trường. Các đường dẫn này trả 404. Khi đăng nhập lại từ cùng trình duyệt, phiên trước hết hiệu lực.

## Kiểm thử trên máy chủ Windows

Cần Python 3.11+. Lệnh cuối dùng hai phiên tạm với API Docker trên localhost và tự xóa khi kết thúc. Mặc định chỉ kiểm tra case study trong bộ test ngoại tuyến để tránh tiêu hao tín dụng LLM.

```powershell
python -m venv backend/.venv
backend\.venv\Scripts\python.exe -m pip install -q -r backend/requirements.txt
backend\.venv\Scripts\python.exe -m unittest discover -s backend
backend\.venv\Scripts\python.exe -m backend.smoke
```

Để thử riêng tích hợp LLM, lệnh sau gửi một bản nháp giả lập với câu “Xây API bán hàng” đến API cục bộ. Backend có thể tiêu hao tín dụng của nhà cung cấp cho bước viết, soát và sửa. Bài thử chỉ đạt khi phản hồi có X-Case-Mode bằng llm, câu đúng nguồn, chỉ hiện sau duyệt và không đọc được từ phiên thứ hai. Nếu dịch vụ từ chối và ứng dụng chuyển sang mẫu, bài thử báo lỗi để phân biệt với thành công thật.

```powershell
backend\.venv\Scripts\python.exe -m backend.smoke --live-llm
```

## Đối chiếu tiêu chí kiểm thử

| Nhóm | Phép kiểm cho Hustly |
|---|---|
| C1. Tải trang và điều hướng | Health và danh mục trả 200. Đường dẫn không tồn tại trả JSON 404. Mở ba tab chính khi dùng API thật. |
| C2. Phiên và phân quyền | Kiểm tra cả 11 đường dẫn riêng tư, quyền đọc và ghi giữa hai phiên cùng hồ sơ, thay cookie khi đổi hồ sơ và xóa dữ liệu. |
| C3. Nghiệp vụ | Đối chiếu kết quả với dữ liệu gốc, công thức điểm và Information Gain. Cùng điều kiện năm học và hạn nộp áp dụng khi gợi ý và ghi nhận đăng ký. |
| C4. Độ đúng của AI | Lặp 5 lần trên dữ liệu cố định và phản hồi mô phỏng. Kiểm tra ý không có nguồn, nguồn của phiên khác, ngày tự thêm, nội dung bị bác và lỗi kết nối. Phép thử này không đo độ chính xác của model thật. |
| C5. Đầu vào và lỗi | Kiểm tra chuỗi rỗng hoặc quá dài, quá số ý, CV sai loại hoặc vượt dung lượng, kho chưa quét và phản hồi không kèm kết quả cũ. |
| C6. Bảo mật | Kiểm tra 8 lần đăng nhập lỗi, giới hạn và thời gian chờ, header bảo mật cả trên lỗi, preflight và 4 đường dẫn tài liệu đã tắt. |
| C7. Mobile | Kiểm tra 390×844, so sánh chiều rộng nội dung với khung nhìn ở từng tab. Các lỗi giao diện cần xử lý nằm trong docs/handoff.md. |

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
| RATE_LIMIT_PER_MINUTE | Số yêu cầu API mỗi IP trong 60 giây. Riêng POST /api/auth/demo tối đa 5 lượt/IP trong 60 giây kể cả gửi sai. Quá ngưỡng trả 429 và Retry-After tính theo giây. |
| GITHUB_TOKEN | Tùy chọn, chỉ dùng token đọc công khai. GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET và GITHUB_REDIRECT_URI dành cho OAuth sau này. |
| LLM_API_KEY, LLM_BASE_URL, LLM_MODEL_WRITER, LLM_MODEL_CHECKER | Khóa Vilao API và URL HTTPS. Tên model viết và soát đọc từ môi trường. Khi bật, đoạn bằng chứng của case study được gửi đi để viết và soát. |
| MAX_AGENT_STEPS, APPROVAL_TTL_MINUTES | Cấu hình cho vòng lặp và đề xuất chờ duyệt, mặc định 8 bước và 30 phút. |
| LLM_TIMEOUT_SECONDS, MAX_CLAIM_REVISIONS | Timeout từng lần gọi và tối đa hai lần sửa. |
| MODEL_ARMOR_ENABLED, GOOGLE_CLOUD_PROJECT, MODEL_ARMOR_LOCATION | Bật kiểm tra đầu vào và đầu ra cho cả hai model. |
| MODEL_ARMOR_INPUT_TEMPLATE, MODEL_ARMOR_OUTPUT_TEMPLATE | ID template theo vùng cho prompt và phản hồi. |
| GOOGLE_APPLICATION_CREDENTIALS | Đường dẫn xác thực Google trong môi trường chạy. Nếu dùng file trong Docker, cần mount chỉ đọc riêng, ngoài image. Khi trống dùng thông tin xác thực mặc định. |
| VITE_API_BASE_URL, VITE_USE_MOCK | Cấu hình công khai của Vite, không chứa khóa. |

## Cách hiểu kết quả và giới hạn

- Lọc năm học và hạn trước khi xếp hạng. Điểm sẵn sàng chia đều theo kỹ năng, nhân hệ số nguồn 1 / 0,7 / 0,4 và mức 1 / 0,85 / 0,5 theo thứ tự từ cao xuống thấp. Thiếu bằng chứng vẫn là unknown.
- Điểm xếp hạng dùng 50% năng lực, 30% sở thích, 20% hành vi. Khi chưa có hành vi dùng 62,5% và 37,5%. Nếu áp dụng mục tiêu thì phần sở thích gồm 70% độ khớp thẻ và 30% phù hợp mục tiêu. Hành vi giảm một nửa sau 30 ngày. Trọng số chưa kiểm định. Điểm không phải xác suất thắng hoặc được nhận thực tập. Chưa đủ dữ liệu về mức cạnh tranh.
- CV chỉ là tự khai. Hỗ trợ TXT, Markdown UTF-8, PDF văn bản tối đa 2 MB, 12 trang. Trích theo từ khóa có thể bỏ sót. GitHub xét tối đa 5 kho công khai gần đây và 8 commit mỗi kho, đối chiếu tài khoản tác giả. Chưa xác minh người nhập tên sở hữu tài khoản qua OAuth.
- AI vẫn có thể sai. Model chọn trích dẫn có nhãn, không tự cho điểm. Mỗi bản nháp nhận tối đa 12 ý kể cả commit. SDK không tự thử lại để tránh phát sinh phí ngoài dự kiến. Khi thiếu cấu hình hoặc dịch vụ lỗi, API dùng mẫu cục bộ và trả X-Case-Mode bằng template. Khi dùng LLM, giá trị là llm. Các ý bị từ chối khi soát không được khôi phục khi chuyển sang mẫu. Nếu Model Armor chặn đầu vào, API trả 422. Chưa xác thực dịch vụ Vilao API và Model Armor trực tiếp bằng tài khoản thật.
- Bản Docker hiện chạy cục bộ cho demo. Chủ dự án phụ trách triển khai công khai. Không dùng dữ liệu nhạy cảm, mật khẩu mẫu hay chế độ development khi đưa lên mạng.

## Kiểm tra khi triển khai

Phản hồi của API có CSP, X-Frame-Options, X-Content-Type-Options, Referrer-Policy và Cache-Control. HSTS bật khi dùng HTTPS hoặc APP_ENV=production. Kiểm tra riêng các header trên máy chủ phục vụ React và reverse proxy. Chính sách CSP dành cho JSON của backend sẽ chặn script của giao diện nếu dùng nguyên xi.

Giới hạn tần suất dùng bộ nhớ từng tiến trình và địa chỉ kết nối trực tiếp. Container không tin cậy IP do client tự khai. Nếu chạy sau proxy hoặc nhiều bản sao, cần áp giới hạn theo IP thật tại proxy tin cậy và dùng bộ đếm dùng chung. Khi kiểm tra lại trên HTTPS, xác nhận cookie Secure, CORS theo đúng FRONTEND_ORIGIN và không lộ thông tin phiên bản của proxy.
