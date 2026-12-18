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

## Codex · Team Workspace · 18/12/2026

### Backend B1–B4 trên feat/team-backend

- Dùng lại cookie phiên, bộ giới hạn tần suất, lỗi JSON, từ điển kỹ năng, bộ đọc CV, commit GitHub đã kiểm tra tác giả và cổng LLM có Model Armor. Các công cụ nhóm dùng chung vòng lặp agent, thẻ duyệt, hạn duyệt và API quyết định.
- Thêm bảng `teams`, `team_members` qua `backend.seed`. Kế hoạch từng phiên bản, báo cáo, đề xuất và đóng góp nằm trong JSON của nhóm. PostgreSQL khóa dòng nhóm khi ghi. Từ chối hoặc hết hạn giữ nguyên dữ liệu đã duyệt. `DELETE /api/me/data` xóa phần của người dùng trong nhóm. Nếu chủ nhóm rời phiên, quyền được chuyển cho thành viên còn phiên. Nhóm hết thành viên được xóa.
- Đã nối cả 7 endpoint ở mục 6. Đặt `TEAM_FEATURE_ENABLED=false` để tắt backend nhóm. Giao diện đang đọc cờ riêng `VITE_TEAM_FEATURE_ENABLED`. Tên tab lấy từ `VITE_TEAM_TAB_LABEL`. Dùng `VITE_USE_MOCK=false` để thử backend.
- Đã đăng ký `get_team`, `analyze_member`, `draft_team_plan`, `save_team_plan`, `report_task_done`, `propose_contribution` và `add_contribution_to_profile`. Yêu cầu thông thường đi qua `POST /api/agent/runs` với trường `message`. Khi có nhiều nhóm, ghi đúng tên nhóm hoặc ID trong yêu cầu. LLM chọn công cụ. Lượt lập kế hoạch và lượt đối chiếu tin nhắn không có quyền gọi công cụ.

### Cách thử và các điểm cần Antigravity nối

1. Mở hai trình duyệt hoặc hai cửa sổ có cookie riêng, đăng nhập hai hồ sơ khác nhau trước khi mời. Chủ nhóm bấm **Ghép nhóm**. Thành viên được mời mở cùng cuộc thi bằng `POST /api/teams` với cùng `contest_id` để lấy lại đúng nhóm. Đổi hồ sơ trong cùng trình duyệt hủy phiên trước.
2. Danh sách mời hiện dùng `it`, `marketing`, `newbie`. API chấp nhận các bí danh này và trả ID khớp `profile.id` là `minh`, `lan`, `newbie`. Khi lọc danh sách mời cần quy đổi bí danh. Nếu người nhận chưa đăng nhập, lời mời ở trạng thái `pending`. Chủ nhóm mời lại sau khi họ đăng nhập. Nếu có nhiều phiên cùng hồ sơ, dùng `team_invite_id` từ `GET /api/me/profile` của người nhận trong trường `user_id`. Cần thêm ô nhập mã và nút mời lại cho giao diện.
3. Mỗi người tự bật quyền đọc CV trong nhóm. Khi chưa đồng ý, backend chặn cả tải lên lẫn phân tích. Chỉ dùng CV giả lập. Có thể dùng hồ sơ mẫu khi chưa tải tệp. Phân tích cá nhân chỉ hiện cho chính người đó và chủ nhóm. GitHub dùng dữ liệu đã nhập với quyền riêng. Sau khi thu hồi, làm mới nhóm và xóa thẻ phân tích cũ trên giao diện.
4. Nhờ agent phân tích, lập kế hoạch. Duyệt `save_team_plan` để tạo phiên bản mới. Nếu sửa phân công, gửi `edited.tasks` gồm tiêu đề, mô tả, người phụ trách, mã kỹ năng và trọng số như bản nháp. Backend tự tạo ID và trạng thái. Sau mỗi yêu cầu nhóm cần đọc lại Team để cập nhật phân tích và backlog.
5. Chỉ ô tiến độ gửi `POST /api/teams/{id}/messages`. Công cụ chỉ xét việc của người gửi. Chủ nhóm duyệt việc thành viên. Việc của chủ nhóm cần người khác duyệt. Nhóm một người có nhãn **Chưa có người xác nhận độc lập**.
6. **Duyệt khác phiên**. Đọc `Team.pending_approvals` từ `GET /api/teams/{id}` và hiển thị bằng `ApprovalCardView` trong phiên có quyền duyệt. Hiện giao diện chỉ hiển thị thẻ từ lượt chạy cục bộ. Có thể nhờ agent xem đề xuất đang chờ của nhóm qua `get_team`. Dùng lại `POST /api/agent/approvals/{approval_id}`. Đọc lại nhóm sau quyết định. Trạng thái `pending_done` tự biến mất khi từ chối hoặc quá hạn.
7. Sau khi xử lý các báo cáo chờ duyệt, chủ nhóm nộp liên kết HTTP(S) rồi đề xuất đóng góp. Mỗi người tự xác nhận phần mình. Chỉ sau lần duyệt `add_contribution_to_profile` tiếp theo, bản ghi mới xuất hiện trong `contributions` của hồ sơ và portfolio. `portfolio.items` vẫn chỉ chứa case study. Điểm và số việc không thể sửa bằng `edited`.
8. Mức 4 đã có phía backend. Có thể thêm ô đồng ý mặc định tắt khi duyệt đưa lên hồ sơ. Gửi `edited.share_in_matching=true` nếu chính người dùng chọn. Khi đó `contribution_summary` chỉ gồm số việc, số cuộc thi và nhãn nguồn. Có trong phản hồi ghép đội và dữ liệu thành viên khi nhóm đang hình thành. Không dùng thông tin này để xếp hạng hoặc loại người.

### Cách tính và rủi ro

Ngưỡng mặc định là 3 việc đã được duyệt hoàn thành của cả nhóm trong phiên bản kế hoạch hiện hành. Dưới ngưỡng trả `score=null` và **Chưa đủ dữ liệu**. Cơ sở trên hồ sơ là số việc cá nhân hoàn thành trên số được giao và số cuộc thi. Hai trọng số 0,6 và 0,4 là đề xuất chưa kiểm chứng.

Chủ nhóm có thể báo hoặc duyệt thiên vị. Từng thành viên được duyệt hoặc từ chối phần của mình trước khi đưa vào hồ sơ. Nhãn **Nhóm xác nhận** cho biết đây là bằng chứng do nhóm xác nhận, chưa được xác minh độc lập.

### Kiểm thử cục bộ

Chạy từ thư mục gốc bằng PowerShell. Bộ kiểm thử thay phản hồi Vilao bằng dữ liệu giả lập. Lệnh PostgreSQL tạo schema tạm riêng trên máy cục bộ, xóa schema đó sau từng ca.

```powershell
backend\.venv\Scripts\python.exe -m unittest discover -s backend
$env:TEAM_TEST_POSTGRES = "1"
backend\.venv\Scripts\python.exe -m unittest backend.test_team
Remove-Item Env:TEAM_TEST_POSTGRES
docker compose up -d --build --wait api
```

Đã qua 51 kiểm thử trong thư mục làm việc và chạy lại 11 kiểm thử nhóm với PostgreSQL. Hai người duyệt đồng thời nhận một 200 và một 409. Đã thử trực tiếp với Docker ở cổng 8000 bằng ba phiên tạm, kiểm tra quyền truy cập, cấp và thu hồi quyền CV, xóa phiên và các đường dẫn tài liệu API. Chưa gọi Vilao thật cho tính năng này, chưa kiểm tra giao diện đa phiên và chưa deploy công khai.
