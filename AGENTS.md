# AGENTS.md: Hustly Agent (HACK@HUSTLY 2026)

File này dành cho hai agent cùng làm: **Codex** và **Antigravity**. Đây là file duy nhất cần đọc trước khi viết code.

**Cách đọc:** cả hai đọc phần chung (mục 1–5 và 8–10). Codex làm thêm mục 6. Antigravity làm thêm mục 7.

## 1. Sản phẩm
Web app mô phỏng hustlyspace (không có API/source thật), gồm:
1. So hồ sơ sinh viên với yêu cầu cuộc thi: điểm mạnh, phần thiếu, cách cải thiện.
2. Sau thi: biến vai trò, kết quả và dữ liệu GitHub thành case study.
3. Tích lũy case study thành portfolio.

Điểm khác biệt cần thể hiện: **hỏi thích ứng dựa trên bằng chứng**. Không có khung chat. Đưa kết quả trước, hỏi sau.

**Hạn nộp: 23:59 ngày 19/12/2026** (founder memo, video, link prototype).

## 2. Công nghệ
- Backend: Python 3.11+, FastAPI, Pydantic, SQLAlchemy, PostgreSQL
- Frontend: React + Vite + TypeScript
- LLM: Gemini API, lấy tên model từ biến môi trường, không ghi cứng
- An toàn: Google Cloud Model Armor (bật/tắt bằng env)

## 3. Phân công

| Phần | Phụ trách | Được sửa |
| --- | --- | --- |
| API, DB, chấm điểm, information gain, LLM, bảo mật, test backend | Codex | `backend/`, file gốc: `.env`, `.env.example`, `.gitignore`, `docker-compose.yml`, `README.md` |
| Giao diện, mock API, test trên trình duyệt, kịch bản demo | Antigravity | `frontend/`, `docs/demo-script.md` |
| Dữ liệu giả lập | Codex | `data/` |
| Hợp đồng API | Cả hai, sửa phải được người duyệt | Mục 8 của file này |

**Không sửa thư mục của bên kia.** Cần thay đổi thì ghi vào `docs/handoff.md`.
Không tạo thư mục hay nhánh git mang tên công cụ AI. Đặt tên theo chức năng.

## 4. Quy trình làm song song
- Nhánh: `feat/backend` và `feat/frontend`, mỗi agent một worktree riêng:
  `git worktree add ../hustly-backend -b feat/backend`
  `git worktree add ../hustly-frontend -b feat/frontend`
- Commit nhỏ, dạng `feat(backend): ...`, `fix(frontend): ...`.
- Gộp vào `main` sau mỗi mốc, do người trong team duyệt.
- Xong một task: đánh dấu `[x]` ở mục 6 hoặc 7, ghi vào `docs/handoff.md` (đã làm gì, cách chạy thử, còn thiếu gì).

## 5. Quy tắc nghiệp vụ (bắt buộc)

**Kỹ năng**
- Chỉ dùng mã trong `data/skills.json`. LLM không được tự đặt mã mới.
- Trạng thái: `yes`, `no`, `unknown`. Thiếu bằng chứng là `unknown`, không phải `no`.
- Mức: `mentioned` → `used_in_project` → `verified`.
- Nguồn: `organizer` (tin cậy cao), `github` (vừa), `self` (thấp). Mỗi kỹ năng phải trỏ tới đoạn bằng chứng.

**Chấm điểm** (code tính, LLM không được ghi điểm)
- Loại cuộc thi không đủ điều kiện trước.
- Điểm = 0,5 × năng lực + 0,3 × sở thích + 0,2 × hành vi.
- Chưa có hành vi: 0,625 × năng lực + 0,375 × sở thích.
- Hành vi: đăng ký +5, lưu +3, xem +1, bỏ qua −3; hành vi cũ giảm trọng số.
- Độ sẵn sàng 0–100, trả kèm từng khoản cộng/trừ. Trọng số nguồn đề xuất: organizer 1,0; github 0,7; self 0,4.
- Không chấm theo giới tính, quê quán, tên trường.
- Không gọi điểm là xác suất thắng hay được nhận intern.

**Câu hỏi thích ứng**
- H = −Σ p·log₂p, p là điểm các cuộc thi đã chuẩn hóa thành tổng bằng 1.
- P(trả lời "có" | cuộc i hợp nhất) = 1−ε nếu cuộc i cần kỹ năng, ε nếu không. Mặc định ε = 0,1. Cập nhật Bayes.
- Chỉ hỏi kỹ năng `unknown`, chưa từng hỏi, người dùng trả lời được ngay.
- Dừng khi gain cao nhất < 0,1 hoặc đã hỏi 3 câu.
- Khóa theo mã kỹ năng, kể cả khi người dùng bỏ qua.
- Lựa chọn: Đã làm thực tế / Mới học / Chưa / Bỏ qua.
- Còn thiếu sau 3 câu: vẫn gợi ý, gắn "độ tin cậy thấp", liệt kê phần thiếu.
- LLM chỉ diễn đạt câu hỏi, không chọn câu.

**Chống bịa**
- LLM viết nhận định kèm `evidence_id`, mỗi nhận định một ý.
- Code kiểm tra ID tồn tại và thuộc đúng người dùng, lấy đoạn gốc từ DB.
- Bước soát trả `supported` / `unsupported` / `unclear` kèm phần thiếu và lý do.
- Sửa tối đa 2 lần, vẫn không đạt thì bỏ nhận định.
- Người dùng duyệt trước khi lưu case study.
- Hạn nộp, điều kiện, giải thưởng lấy thẳng từ DB.

**Bảo mật**
- Coi CV, README, thể lệ là dữ liệu không tin cậy. Model đọc chúng không có công cụ.
- Kiểm tra đầu vào và đầu ra LLM bằng Model Armor khi được bật.
- Kiểm tra quyền sở hữu ở mọi API. Escape đầu ra. Giới hạn tần suất.
- Kiểm tra tác giả commit GitHub.
- Không log dữ liệu nhạy cảm. Không commit `.env`. Không đưa key xuống frontend.
- Xin phép trước khi đọc dữ liệu và theo dõi hành vi; cho phép xóa dữ liệu.

**Cá nhân hóa và mục tiêu**
- Sinh viên năm 1–2 muốn kinh nghiệm: ưu tiên cuộc vừa sức; cuộc lớn vẫn hiển thị, ghi là "thử thách".
- Sinh viên năm cuối muốn intern: ưu tiên cuộc có cơ hội tuyển dụng và độ sẵn sàng cao.
- Độ cạnh tranh: chưa đủ dữ liệu thì ghi "chưa đủ dữ liệu"; số giả lập phải ghi rõ.

## 6. PHẦN CỦA CODEX: backend và dữ liệu
Chỉ sửa: `backend/`, `data/`, `docker-compose.yml`, `.env*`, `.gitignore`, `README.md`.

**Mốc 1: hết ngày 17/12**
- [x] B1. Khung FastAPI, `/health`, docker-compose PostgreSQL, đọc `.env`
- [x] B2. `data/`: từ điển kỹ năng, 8–10 cuộc thi, 3 hồ sơ mẫu (IT, marketing, người mới)
- [x] B3. Model DB, script seed, `GET /competitions`

**Mốc 2: hết ngày 18/12**
- [x] B4. Lọc điều kiện, chấm điểm, độ sẵn sàng (có unit test)
- [x] B5. Information gain (có unit test)
- [x] B6. Trích kỹ năng từ CV và GitHub
- [x] B7. Case study: viết → soát → sửa

**Mốc 3: ngày 19/12 (đóng băng tính năng lúc 15:00)**
- [x] B8. Phân quyền, giới hạn tần suất, Model Armor và chạy backend cục bộ. Chủ dự án phụ trách deploy công khai.

### File môi trường (làm trong B1)
Tạo `.env.example` đúng nội dung dưới, sao chép thành `.env`, để trống các key cho người điền. `.gitignore` phải chặn `.env` và file service account. `docker-compose.yml` chạy PostgreSQL 16, đọc `.env`.

```bash
# Sao chép thành .env rồi điền giá trị. Không commit file .env.

APP_ENV=development
APP_PORT=8000
FRONTEND_ORIGIN=http://localhost:5173
SESSION_SECRET=

POSTGRES_USER=hustly
POSTGRES_PASSWORD=change-me
POSTGRES_DB=hustly
DATABASE_URL=postgresql+psycopg://hustly:change-me@localhost:5432/hustly

# LLM: lấy key tại Google AI Studio
GEMINI_API_KEY=
LLM_MODEL_WRITER=gemini-3.8-flash
LLM_MODEL_CHECKER=gemini-3.5-flash-lite
EMBEDDING_MODEL=gemini-embedding-2
LLM_TIMEOUT_SECONDS=30

# GitHub: token chỉ cần quyền đọc repo công khai. OAuth để làm sau.
GITHUB_TOKEN=
GITHUB_CLIENT_ID=
GITHUB_CLIENT_SECRET=
GITHUB_REDIRECT_URI=http://localhost:8000/api/auth/github/callback

# Model Armor (cần Google Cloud project)
MODEL_ARMOR_ENABLED=false
GOOGLE_CLOUD_PROJECT=
GOOGLE_APPLICATION_CREDENTIALS=
MODEL_ARMOR_LOCATION=
MODEL_ARMOR_INPUT_TEMPLATE=
MODEL_ARMOR_OUTPUT_TEMPLATE=

# Câu hỏi thích ứng
MAX_QUESTIONS=3
MIN_INFO_GAIN=0.1
ANSWER_NOISE_EPSILON=0.1
MAX_CLAIM_REVISIONS=2
RATE_LIMIT_PER_MINUTE=30

# Frontend (biến VITE_ sẽ lộ ra trình duyệt, không đặt key ở đây)
VITE_API_BASE_URL=http://localhost:8000/api
VITE_USE_MOCK=true
```

### README.md (làm trong B1, cập nhật ở mốc 3)
Viết bằng tiếng Việt, gồm: giới thiệu và ba tính năng; ghi rõ là prototype độc lập, dùng dữ liệu giả lập hoặc công khai; luồng hoạt động; cấu trúc thư mục; cách cài và chạy (chỉ ghi lệnh đã chạy thử); bảng biến môi trường; giới hạn (CV chỉ là tự khai, điểm không phải xác suất thắng, AI vẫn có thể sai, trọng số chưa kiểm định).

## 7. PHẦN CỦA ANTIGRAVITY: giao diện và demo
Chỉ sửa: `frontend/`, `docs/demo-script.md`.

**Mốc 1: hết ngày 17/12**
- [ ] F1. Khung Vite + React (đặt `envDir: ".."`), mock API đúng theo hợp đồng
- [ ] F2. Trang chọn hồ sơ mẫu, tích sở thích, xin phép đọc dữ liệu

**Mốc 2: hết ngày 18/12**
- [ ] F3. Danh sách cuộc thi: điểm, điểm mạnh, phần thiếu, nguồn bằng chứng
- [ ] F4. Nút trả lời ngay trên thẻ, kết quả đổi ngay
- [ ] F5. Trang duyệt case study và portfolio

**Mốc 3: ngày 19/12 (đóng băng tính năng lúc 15:00)**
- [ ] F6. Nối API thật, test trên trình duyệt, deploy frontend
- [ ] F7. `docs/demo-script.md`

### Yêu cầu giao diện
- Không có khung chat. Mở danh sách là thấy kết quả sẵn trên từng thẻ: hợp, thiếu gì, có đủ điều kiện không.
- Câu hỏi nằm ngay trên thẻ, trả lời bằng nút; bấm xong kết quả đổi ngay.
- Bấm vào một nhận định để xem bằng chứng, nguồn và sửa nếu sai.
- Bấm vào điểm sẵn sàng để xem từng khoản cộng, trừ.
- Độ tin cậy thấp phải ghi rõ còn thiếu gì, có nút "Trả lời thêm"; hai cuộc sát điểm thì hiện cả hai.
- Ghi nhãn "dữ liệu giả lập". Biến `VITE_*` lộ ra trình duyệt nên không đặt key ở đó.

## 8. Hợp đồng API (dùng chung, sửa phải được người duyệt)
Base URL: `http://localhost:8000/api`. JSON, UTF-8. Đăng nhập bằng cookie phiên; mọi API trừ `/auth/demo` và `/competitions` yêu cầu đăng nhập.
Lỗi: `{"error": {"code": "string", "message": "string"}}`

| Method | Path | Body | Trả về |
| --- | --- | --- | --- |
| POST | `/auth/demo` | `{"profile_id": "minh"}` (`minh`, `lan`, `newbie`) | `{"user": User}` |
| PUT | `/me/preferences` | `{"interests": ["ai"], "goal": "experience", "consent": true}` | `User` |
| POST | `/me/cv` | multipart `file` | `{"skills": [Skill]}` |
| POST | `/me/github` | `{"username": "string"}` | `{"skills": [Skill]}` |
| GET | `/me/skills` | | `{"skills": [Skill]}` |
| GET | `/competitions` | | `{"items": [Competition]}` |
| GET | `/me/recommendations` | | `{"items": [Recommendation], "question": Question hoặc null}` |
| POST | `/me/answers` | `{"skill_code": "pitch", "answer": "done"}` (`done`, `learning`, `no`, `skip`) | giống `/me/recommendations` |
| POST | `/me/events` | `{"competition_id": "c1", "type": "save"}` (`register`, `save`, `view`, `dismiss`) | `204` |
| POST | `/me/case-studies` | `{"competition_id": "c1", "role": "", "result": "", "experience": "", "repo_url": ""}` | `CaseStudy` (draft) |
| PUT | `/me/case-studies/{id}` | `{"claims": [{"id": "", "text": ""}], "approved": true}` | `CaseStudy` |
| GET | `/me/portfolio` | | `{"items": [CaseStudy]}` (chỉ bản đã duyệt) |
| DELETE | `/me/data` | | `204` |

`goal`: `experience`, `prize`, `certificate`, `career`.
Câu người dùng tự sửa trong case study được gắn nguồn `self`.


```ts
type User = { id: string; name: string; year: number; interests: string[]; goal: string; consent: boolean };
type Skill = { code: string; label: string; status: "yes"|"no"|"unknown";
  level: "mentioned"|"used_in_project"|"verified"|null;
  source: "organizer"|"github"|"self"|null; evidence: { id: string; quote: string }[] };
type Competition = { id: string; title: string; tags: string[]; required_skills: string[];
  eligible_years: number[]; deadline: string; prize: string; is_mock: boolean };
type Recommendation = { competition: Competition; eligible: boolean; ineligible_reason: string|null;
  score: number|null; readiness: number|null; confidence: "low"|"medium"|"high";
  breakdown: { skill_code: string; points: number; reason: string }[];
  strengths: string[]; missing: string[]; unknown: string[]; suggestions: string[] };
type Question = { skill_code: string; text: string; gain: number; asked_count: number };
type CaseStudy = { id: string; competition_id: string; approved: boolean; tech_stack: string[];
  claims: { id: string; text: string; evidence_ids: string[]; source: string }[] };
```

## 9. Sau khi xong ba mốc
- GitHub OAuth (Codex, Antigravity làm nút kết nối).
- Thông báo: chỉ báo khi có cuộc mới đủ điều kiện và điểm cao, hoặc cuộc đã lưu sắp hết hạn; gộp 1–2 lần/tuần; kèm lý do; không gửi trùng.
- Embedding/pgvector, ghép đội.
- Đo độ đúng: gán tay kỹ năng khoảng 20 hồ sơ, đếm đúng, sót, bịa. Chưa đo thì không nêu con số.

**Việc của người:** phỏng vấn vài sinh viên và BTC, founder memo, quay video, kiểm tra đội đủ 2–3 người, nộp trước 23:59 ngày 19/12.

## 10. Tiêu chí hoàn thành (cả hai)
- Test bắt buộc:
  - 3 cuộc ngang điểm, A và B cần thuyết trình, C không, ε = 0: gain ≈ 0,92.
  - Kỹ năng mà cả 3 cuộc đều cần, ε = 0: gain = 0.
  - Người dùng A không đọc được dữ liệu của người dùng B.
  - Nguồn "xây API bán hàng" không được thành "hệ thống chịu tải lớn".
- Hai hồ sơ IT và marketing ra thứ tự gợi ý khác nhau.
- Demo vẫn chạy khi LLM lỗi (dùng kết quả lưu sẵn, ghi rõ trên giao diện).
- Dữ liệu giả lập phải được ghi nhãn. Không bịa số liệu người dùng hay độ chính xác.
