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

## Rà soát theo tiêu chí VinUni — 17/12/2026

### Các việc cần Antigravity sửa trong F6

Đã kiểm tra bằng trình duyệt ở http://localhost:5173 với VITE_USE_MOCK=false. Giữ nguyên phạm vi frontend theo xác nhận của chủ dự án.

1. **C7, tràn ngang trên hồ sơ.** Mở khung 390×844, chọn Minh, kéo tới ô GitHub. Trình duyệt có thanh cuộn nên chiều rộng nội dung khả dụng là 360 px. Trang rộng 438 px, ô nhập và nút Quét vượt mép. Cho cột grid và input co với min-width: 0, xếp nút xuống dòng nếu cần. Kiểm tra lại scrollWidth <= clientWidth ở cả ba tab. Trước khi chọn hồ sơ, trang gợi ý và portfolio chưa có bản nháp đều vừa khung.
2. **C3, dữ liệu từ mock khi dùng API thật.** Thẻ chọn Minh ghi năm 3 nhưng sau đăng nhập API trả Minh năm 4. Thẻ Lan nói có nguồn BTC, dữ liệu mẫu thật dùng self. Khi dùng realApi, lấy thông tin đã đăng nhập từ User và Skill, bỏ mô tả nguồn hoặc năm không khớp trước đăng nhập. Đối chiếu mã và nhãn trong data/skills.json, không ghép mô tả cuộc thi từ mock bằng ID c1–c8. Xem thêm các thẻ sở thích it/social trong dữ liệu thật.
3. **C2/C5, dữ liệu cũ.** Trong App.tsx, khi đổi hồ sơ hãy dọn evidenceLookup, savedIds, registeredIds, dismissedIds, kết quả, câu hỏi, portfolio và draft trước khi hiện người mới. Hiện tại nếu đồng bộ lỗi sau login, dữ liệu người cũ có thể còn trên màn hình. Sau khi sửa kỹ năng ở API thật cũng cần làm mới evidenceLookup. Chỉ gửi events sau khi người dùng đồng ý.
4. **C5, thông báo thành công sai.** Hàm tạo và duyệt trong App.tsx bắt lỗi nhưng vẫn trả Promise thành công cho PortfolioView.tsx. Khi API từ chối, chỉ báo lỗi, không hiện thông báo đã lưu, không xóa form. Khi tạo lại bị lỗi, không gắn bản nháp cũ với dữ liệu vừa nhập. Thử tạo khi chưa đồng ý (403) và khi gửi URL kho không hợp lệ (422). Kiểm tra tương tự cho đổi consent.
5. **C6, khi triển khai.** Trang Vite local chưa có CSP. Header bảo mật của API chỉ áp dụng cho cổng 8000. Đặt chính sách phù hợp tài nguyên React trên máy chủ phục vụ frontend, kiểm tra lại trên HTTPS. Không dùng nguyên CSP chặn mọi tài nguyên của API cho trang React.

### Kết quả backend và tích hợp

- C1/C2/C6 đã kiểm tra trên Docker cục bộ. Health và danh mục trả 200. Tài liệu /docs, /redoc, /openapi.json, /docs/oauth2-redirect đều trả 404. Mọi API /me yêu cầu phiên. Đăng nhập lại làm phiên cũ hết hiệu lực. POST /api/auth/demo giới hạn 5 lần mỗi IP trong 60 giây, có Retry-After. Khi triển khai sau proxy xem README.
- C3/C5 đã đồng bộ điều kiện đăng ký với xếp hạng, kiểm tra biên thời hạn, kích thước đầu vào, kho chưa quét và lỗi không kèm dữ liệu cũ. Đã bổ sung kiểm thử đối chiếu danh mục và nguồn bằng chứng lặp 5 lần với dữ liệu cố định.
- C4 chuyển sang Vilao theo cấu hình hiện hành. Model claude-3-sonnet trả 403 và không có trong danh sách của khóa thử. Theo yêu cầu của chủ dự án, chỉ máy local chuyển sang claude-sonnet-5-5 cho cả viết và soát. **Antigravity cần sửa thông báo xin phép trong ProfileView.tsx** để không ghi cứng tên model cũ. Trước khi dùng dữ liệu thật hãy ghi rõ bên nhận dữ liệu và phạm vi gửi.
- Lần chạy thật với model mới trả X-Case-Mode=template do KeyError. Luồng mẫu qua duyệt, cách ly và xóa được kiểm tra thành công. Đã sửa bộ đọc phản hồi, thêm kiểm tra theo từng bước và log tên trường cố định, không lưu nội dung. Lỗi gốc chưa xác định được chính xác. Sau sửa chỉ thử bằng dữ liệu mô phỏng. Chưa xác minh thành công bước viết và soát bằng LLM thật. Model Armor vẫn tắt ở máy local.
- Chạy kiểm tra ngoại tuyến theo README. Chỉ chạy --live-llm nếu chấp nhận dùng tín dụng API. Không lấy kết quả ở chế độ template làm bằng chứng model hoạt động.

## Codex · Chuyển sang agent theo mục 8 mới (17/12)

- B0 đã rà lại backend và 28 trang QA. Giữ bộ tính điểm, Information Gain, trích kỹ năng, đối chiếu nguồn, kiểm tra tác giả GitHub, session và các chốt bảo mật C2/C6. Các API cũ sửa kỹ năng, ghi sự kiện, duyệt trực tiếp bản nháp không phù hợp HITL mới. Không nối các nút duyệt mới vào API ghi cũ.
- B1 thêm bảng hustly_profiles và ba hồ sơ giả lập it, marketing, newbie. Domain và skillset là tự khai. Không suy năm học từ ngày sinh. Giữ 8 cuộc thi, từ điển kỹ năng, seed theo ID. Cấu hình local cũ được bảo toàn. Thêm MAX_AGENT_STEPS và APPROVAL_TTL_MINUTES.
- B1b dùng OpenAI SDK, endpoint Vilao lấy từ môi trường. Mã kiểm tra ngẫu nhiên chỉ sinh sau khi nhận tool_calls. Lần đầu chưa xác nhận được tool_calls (ModelFormatError). Không coi kết quả mô phỏng là đã đạt B1b.
