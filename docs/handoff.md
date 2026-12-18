# Handoff Log — Hustly Agent

## Frontend (Antigravity) — Cập nhật 17/12/2026

### Đã hoàn thành
- **F1 (`frontend/`)**: Khung Vite 6 + React 19 + TypeScript với `envDir: ".."`, cấu hình chuyển đổi `VITE_USE_MOCK` và `VITE_API_BASE_URL` (không đặt API key nào ở biến `VITE_*`).
- **Mock API & Động cơ chấm điểm cục bộ (`frontend/src/api/`)**:
  - Đúng 100% hợp đồng API ở mục 8 `AGENTS.md` (`types.ts`, `mockApi.ts`, `realApi.ts`).
  - Thuật toán lọc điều kiện, chấm điểm (`0,5/0,3/0,2` và `0,625/0,375`), độ sẵn sàng 0–100 kèm breakdown theo trọng số nguồn (`organizer: 1,0`, `github: 0,7`, `self: 0,4`), Information Gain (`scoringEngine.ts`).
  - Unit test Vitest (`src/api/scoringEngine.test.ts`): 5/5 test pass (gồm test `gain ≈ 0,92`, `gain = 0`, khác biệt xếp hạng IT vs Marketing, lọc năm học, khóa kỹ năng sau 3 câu).
- **F2 (`ProfileView.tsx`)**: Chọn 3 hồ sơ mẫu (`minh`, `lan`, `newbie`), chọn sở thích, mục tiêu, checkbox xin phép đọc dữ liệu & theo dõi hành vi, nút xóa toàn bộ dữ liệu (`DELETE /me/data`), tải CV (`POST /me/cv`), quét GitHub (`POST /me/github`), và bản đồ kỹ năng bấm vào xem bằng chứng gốc + sửa.
- **F3 & F4 (`RecommendationsView.tsx`)**:
  - Không có khung chat; mở ra thấy ngay kết quả trên từng thẻ.
  - Câu hỏi thích ứng nằm trực tiếp trên thẻ với 4 nút (`Đã làm thực tế`, `Mới học`, `Chưa`, `Bỏ qua`), bấm xong cập nhật điểm & thứ tự ngay lập tức.
  - Bấm vào độ sẵn sàng xem chi tiết cộng/trừ; bấm vào từng kỹ năng xem bằng chứng gốc & sửa.
  - Hiển thị cả hai cuộc thi khi sát điểm (chênh ≤ 5 điểm); ghi rõ phần thiếu + nút `Trả lời thêm` khi độ tin cậy thấp; nhãn `Dữ liệu giả lập`, `Thử thách`, `Ưu tiên thực tập`; nút mô phỏng chế độ dự phòng khi LLM lỗi.
- **F5 (`PortfolioView.tsx`)**: Tạo bản nháp Case Study sau thi, xem bằng chứng từng nhận định, sửa nhận định (tự chuyển nguồn sang `self`), duyệt trước khi lưu vào Portfolio (`GET /me/portfolio` chỉ hiện bản đã duyệt).
- **F7 (`docs/demo-script.md`)**: Hoàn thành kịch bản demo 6 cảnh (3 phút – 3 phút 30 giây).

### Cách chạy thử
```powershell
cd frontend
npm install
npm test        # Chạy 5 unit tests chấm điểm & Information Gain
npm run build   # Kiểm tra TypeScript & build production
npm run dev     # Chạy giao diện tại http://localhost:5173 (mặc định Mock API)
```

### Còn thiếu / Cần phối hợp với Backend (Codex) cho F6
- Backend chưa khởi tạo (`backend/`, `.env`, `data/`). Khi Codex hoàn thành các endpoint ở mục 8 và bật CORS cho `http://localhost:5173` với `allow_credentials=True` (để gửi cookie phiên `credentials: 'include'`), chỉ cần đặt `VITE_USE_MOCK=false` trong `.env` gốc để nối API thật.
- Lưu ý nhỏ cho API thật: hiện tại khi người dùng bấm vào một nhận định trong Case Study (`PortfolioView`), giao diện tra cứu đoạn trích gốc qua `evidence_ids`. Nếu backend trả thêm `evidence_quotes` hoặc cung cấp endpoint tra cứu bằng chứng theo ID (hoặc nhúng trong `/me/skills`), hãy ghi chú lại ở đây để frontend hiển thị đầy đủ nguyên văn từ DB.

## Backend (Codex) — 17/12/2026

B1–B7 đã triển khai. B8 đã có phiên, phân quyền, giới hạn, tích hợp Model Armor và Docker local. Chủ dự án phụ trách deploy công khai. Chưa có cấu hình Google để xác minh thật. Xem README để chạy. Đã qua 17 test và thử hai phiên HTTP với PostgreSQL. GitHub, Gemini, Model Armor dùng phản hồi giả lập trong test.

### Phối hợp F6

- Đủ 13 endpoint theo mục 8. API ở http://localhost:8000/api, CORS cho http://localhost:5173 với credentials. File .env cục bộ đã đặt VITE_USE_MOCK=false, cần khởi động lại Vite. Không đổi hợp đồng.
- Mỗi lần đăng nhập tạo phiên mới. Hồ sơ ban đầu là dữ liệu giả lập. Khi chưa đồng ý, CV, GitHub, events và tạo case study trả 403. Chỉ gửi sự kiện khi đã đồng ý. Đưa thông tin về việc gửi bằng chứng case study cho Google vào bước xin phép trước khi bật Gemini.
- Đọc header X-Case-Mode khi POST /me/case-studies. Với template, cần hiển thị nhãn dùng mẫu dự phòng. Với gemini, chỉ nhận câu đã soát. Khi không còn câu nào, đề nghị người dùng bổ sung nguồn.
- Kỹ năng có trích dẫn trong /me/skills. Nguồn riêng của case study nằm trong DB của phiên, JSON chỉ có evidence_ids. Cần người duyệt mở rộng mục 8 nếu UI muốn truy vấn nguyên văn riêng cho case study.
- Đã kiểm tra tác giả commit liên kết với username. Chưa có OAuth. Chỉ repo đã quét mới cấp bằng chứng GitHub. Chưa kiểm thử trình duyệt với API thật, thuộc F6.


## Yêu cầu đổi LLM sang Vilao API (`claude-3-sonnet`) — Cập nhật 17/12/2026

Chủ dự án đã chốt chuyển nhà cung cấp LLM từ Gemini API sang **Vilao API** (tương thích OpenAI SDK) với model **`claude-3-sonnet`**:
- Đã cập nhật mục 2 và mục 6 trong `AGENTS.md`:
  - `LLM_API_KEY=`
  - `LLM_BASE_URL=https://api.vilao.ai/v1`
  - `LLM_MODEL_WRITER=claude-3-sonnet`
  - `LLM_MODEL_CHECKER=claude-3-sonnet`
  - `LLM_TIMEOUT_SECONDS=30`
- **Nhờ Codex cập nhật phía backend** (Antigravity không sửa `backend/`, `.env*`, `README.md` theo quy tắc mục 3):
  1. Cập nhật `backend/db.py`, `.env.example`, `.env` và `README.md` sang các biến `LLM_API_KEY`, `LLM_BASE_URL`, `LLM_MODEL_WRITER=claude-3-sonnet`, `LLM_MODEL_CHECKER=claude-3-sonnet`.
  2. Đổi hàm `generate()` trong `backend/studies.py` gọi `POST {LLM_BASE_URL}/chat/completions` với header `Authorization: Bearer {LLM_API_KEY}` và payload chuẩn OpenAI (`model`, `messages`, `temperature: 0`), giữ nguyên cơ chế fallback trả header `X-Case-Mode: template` khi thiếu key hoặc lỗi gọi API.
  3. Cập nhật unit test tích hợp tương ứng trong `backend/test_integrations.py`.
- **Phía Frontend (Antigravity đã cập nhật)**:
  - Cập nhật nội dung xin phép (consent) trong `ProfileView.tsx` nêu rõ việc gửi đoạn bằng chứng case study sang Vilao API (`claude-3-sonnet`) khi bật LLM.
  - Đọc header `X-Case-Mode` khi gọi `POST /me/case-studies` trong `realApi.ts` và hiển thị cảnh báo chế độ mẫu dự phòng (`template`) hoặc nhắc bổ sung bằng chứng nếu không còn câu đạt soát.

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


## Frontend Agent UI + HITL (Antigravity) — Cập nhật 17/12/2026 (theo AGENTS.md bản AI Agent)

### Đã hoàn thành (`F0`–`F6`, `F8`)
- **F0**: Giữ lại `ModalDialog.tsx` (native `<dialog>` theo Modern Web Guidance), `SourceBadge.tsx`, `scoringEngine.ts` (Information Gain) và cấu hình Vite `envDir: ".."`.
- **F1 (Mô phỏng hustlyspace nền tối)**:
  - Menu `Home` / `Projects` / `Your Activities`, nền tối, không dùng logo thật, gắn nhãn `Dữ liệu giả lập`.
  - Trang hồ sơ đủ trường mục 2 (`HustlyHomeView.tsx`): tên, bio, tribe, social links, ngày sinh, giới tính, tỉnh, trường, CV (tải lên/hiển thị link), domains (nhiều chọn, nguồn `self`), skillset (tối đa 5, nguồn `self`), nút `Share profile`, consent `read_cv`/`read_github` (`PUT /me/consent`), xóa dữ liệu (`DELETE /me/data`).
  - Chuyển đổi 3 hồ sơ mẫu (`it`, `marketing`, `newbie`) qua `POST /auth/demo` (dọn sạch state người cũ trước khi nạp người mới), không tràn ngang trên mobile 390px.
- **F2–F6 (Floating AI Agent + Tool Calling + HITL)**:
  - Nút mở Agent ở góc phải dưới + `AgentDrawer.tsx`: ô nhập yêu cầu, 4 nút gợi ý sẵn, timeline hiển thị từng bước tool (`get_profile`, `search_competitions`, `get_competition`, `read_cv`, `analyze_github`, `match_profile`, `select_question`, `draft_case_study`, `update_profile`, `publish_portfolio`, `save_competition`), tự động poll `GET /agent/runs/{id}` mỗi 1 giây khi `status === "running"`.
  - Thẻ `recommendation`, thẻ `question` (4 nút trả lời gọi `POST /agent/runs/{id}/answer`), thẻ `case_study`, và thẻ duyệt HITL (`ApprovalCardView.tsx`: so sánh Before/After, nút Duyệt / Sửa / Từ chối gọi `POST /agent/approvals/{id}`, nội dung tự sửa gắn nguồn `self`).
  - Sau khi duyệt `publish_portfolio`, `update_profile` hoặc `save_competition`, trang nền (`Home` / `Projects` / `Your Activities`) tự gọi lại `GET /me/profile` và `GET /me/portfolio` để cập nhật ngay.
- **F8**: Đã cập nhật `docs/demo-script.md` đúng luồng AI Agent + Tool Calling + HITL.
- **Kiểm thử frontend**: `npm test` (3/3 pass: gain ≈ 0,92, 2 yêu cầu khác nhau ra 2 chuỗi tool khác nhau, từ chối HITL không đổi dữ liệu & duyệt 2 lần bị chặn), `npm run build` pass.

### Phối hợp với Backend (Codex) cho F7
- `frontend/src/api/realApi.ts` đã bám đúng 11 endpoint mục 10 (`POST /auth/demo`, `GET /me/profile`, `PUT /me/consent`, `POST /me/cv`, `GET /competitions`, `POST /agent/runs`, `GET /agent/runs/{id}`, `POST /agent/runs/{id}/answer`, `POST /agent/approvals/{id}`, `GET /me/portfolio`, `DELETE /me/data`).
- Lưu ý: khi Codex đang chuyển backend sang kiến trúc Agent mục 10, có thể tạm đặt `VITE_USE_MOCK=true` trong `.env` để demo giao diện Agent cục bộ ngay; khi backend hoàn thành các endpoint `/agent/*` và `/me/profile`, chỉ cần đặt `VITE_USE_MOCK=false` để nối API thật.


## Đề xuất SSE Streaming cho trải nghiệm AI Agent — 17/12/2026
- Chủ dự án yêu cầu các bước Agent suy nghĩ / gọi tool và phản hồi hiển thị dạng **SSE Streaming** mượt mà (chỉ hiện trạng thái đang xử lý trực tiếp, xong tự ẩn, chữ xuất hiện theo luồng).
- Nhờ Codex cân nhắc bổ sung endpoint SSE `GET /api/agent/runs/{id}/stream` (hoặc giữ song song `GET /api/agent/runs/{id}` theo mục 10 để tương thích) khi triển khai `B2`–`B5`.


## Kết quả B1b live với Vilao API (`claude-sonnet-5-5`) — 17/12/2026
- **Nguyên nhân lỗi 400 trước đó**: Vilao `claude-sonnet-5-5` trả lỗi `does not support forced tool_choice; use auto or none` khi truyền `tool_choice={"type":"function",...}`.
- **Đã sửa** [backend/probe.py](file:///e:/KickOff-HackHustly/backend/probe.py#L19) sang `tool_choice="auto"` và chạy kiểm tra thật:
  - `B1b: native tool_calls OK`
  - `B1b: round-trip OK` (model nhận kết quả tool ở lượt 2 và trả đúng mã sinh ngẫu nhiên).
  - `unittest discover -s backend`: **38/38 test pass**.
- **Lưu ý cho Codex khi làm B2–B5**: Trong vòng lặp Agent (`backend/llm.py` / agent loop), **luôn dùng `tool_choice="auto"` hoặc `"none"`**, không dùng forced `tool_choice`.


## Team Workspace ("Teammate") & Điểm đóng góp — Frontend (Antigravity) — 18/12/2026

Đã triển khai đầy đủ phạm vi Frontend **`F1`–`F4`** theo `TEAM_WORKSPACE_FEATURE.md` (không sửa `AGENTS.md`, `backend/`, `data/`, `.env*`):

### Đã hoàn thành (`F1`–`F4`)
- **Cấu hình không cứng tên tab**: đọc từ `VITE_TEAM_TAB_LABEL` (mặc định `Teammate`) và cờ bật/tắt `VITE_TEAM_FEATURE_ENABLED` (mặc định `true`) trong `frontend/src/api/index.ts` và `frontend/src/vite-env.d.ts`.
- **Tái sử dụng thành phần sẵn có**:
  - `ApprovalCardView.tsx`: mở rộng nhãn tiếng Việt thân thiện và xem trước cho 4 tool HITL mới (`save_team_plan`, `report_task_done`, `propose_contribution`, `add_contribution_to_profile`).
  - `AgentDrawer.tsx`: bổ sung tên hiển thị cho 7 tool nhóm và bộ hiển thị cho 3 thẻ mới (`team_analysis`, `team_plan`, `contribution`).
  - `SourceBadge.tsx`: bổ sung nguồn `team` (`Nhóm xác nhận`).
  - `ModalDialog.tsx`: thêm nút **Mở không gian Teammate** sau khi xác nhận ghép đội.
- **Màn hình mới (`TemplateWorkspaceView.tsx`)**:
  - Tab **Teammate** đặt cùng cấp `Home / Projects / Your Activities`; nút **Ghép nhóm** trên thẻ cuộc thi ở `Home` dẫn thẳng sang tab Teammate của đúng cuộc thi đó.
  - 5 khu vực rõ ràng: (1) Thành viên & quyền đọc CV (`cv_consent` mặc định tắt khi mời; thành viên tự bật/tắt trước khi AI đọc CV), (2) Phân tích nhóm (**Điểm mạnh** & **Phần còn thiếu** kèm bằng chứng, không dùng từ "điểm yếu"), (3) Kế hoạch & Backlog (`Chưa làm` / `Chờ duyệt xong` / `Đã hoàn thành`), (4) Khung chat cập nhật tiến độ (thuộc đúng nhóm, tạo thẻ duyệt HITL `report_task_done` trước khi tích xong), (5) Nộp bài & Điểm đóng góp (`Chưa tính` khi chưa nộp bài; `Chưa đủ dữ liệu` khi nhóm hoàn thành `< 3` việc; hiển thị breakdown công thức và nút đề xuất/đưa vào hồ sơ qua duyệt HITL).
- **Hiển thị đóng góp trên Hồ sơ & Portfolio**:
  - `HustlyHomeView.tsx` (cột hồ sơ trái) và `ProjectsView.tsx` hiển thị mục đóng góp nhóm kèm nhãn `Nhóm xác nhận` và cơ sở số việc hoàn thành / cuộc thi.
- **Kiểm thử Frontend**: `npm run build` (`tsc -b && vite build`) pass không lỗi; `npm test` (Vitest) **6/6 pass**, bao gồm unit test công thức điểm đóng góp mục 7 (`0,6 × hoàn thành + 0,4 × tỷ trọng`, chặn tỷ trọng ≤ 1, ẩn điểm khi `< 3` việc) và luồng `cv_consent` + HITL `save_team_plan` / `report_task_done`.

### Cách thử nhanh cục bộ trước khi có Backend `B1`–`B4`
- Đặt `VITE_USE_MOCK=true` trong `.env` gốc rồi chạy `cd frontend; npm run dev` để trải nghiệm trọn vẹn luồng `Teammate` qua `mockAgentApi`.
- Khi `VITE_USE_MOCK=false`, `frontend/src/api/realApi.ts` đã nối sẵn đủ 7 endpoint mục 6 (`POST /teams`, `GET /teams/{id}`, `POST /teams/{id}/members`, `PUT /teams/{id}/members/me/consent`, `POST /teams/{id}/members/{user_id}/cv`, `POST /teams/{id}/messages`, `POST /teams/{id}/submit`). Nhờ Codex triển khai `B1`–`B4` và bổ sung các biến mục 9 vào `.env` / `.env.example`.

### Ghi chú rủi ro & giảm thiểu (Mục 7 `TEAM_WORKSPACE_FEATURE.md`)
- **Rủi ro**: Chủ nhóm có thể báo hoặc duyệt thiên vị khi chấm tiến độ/đóng góp.
- **Giảm thiểu đã áp dụng**: Từng thành viên tự duyệt phần đóng góp của mình trước khi đưa vào hồ sơ (HITL `add_contribution_to_profile`); mọi điểm đóng góp trên hồ sơ và portfolio đều gắn rõ nhãn nguồn **`Nhóm xác nhận`** kèm cơ sở số việc và tên cuộc thi (không gọi là "trình độ" hay "năng lực đã xác minh độc lập").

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
