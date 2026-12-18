# Báo cáo Đo độ đúng Bóc tách Kỹ năng (20 Hồ sơ Gán nhãn tay)

> **Nguồn dữ liệu:** 20 hồ sơ sinh viên giả lập đa ngành gán nhãn chuẩn tại `data/eval_20_profiles.json` (gồm cả câu phủ định, prompt injection và từ đồng nghĩa tiếng Việt). Chạy bằng `backend/evidence.py::extract()`.

## 1. Tổng hợp kết quả

| Chỉ số | Kết quả | Ý nghĩa |
| --- | --- | --- |
| Số hồ sơ kiểm thử | **20** | Đa ngành (IT, AI/Data, Marketing, Design, Startup, Newbie, Prompt Injection) |
| Tổng kỹ năng gán nhãn chuẩn | **59** | Số kỹ năng thực sự có trong 20 hồ sơ |
| Trích xuất **Đúng (TP)** | **56** | Hệ thống nhận diện đúng kỹ năng kèm bằng chứng |
| **Bỏ sót (FN)** | **3** | Có trong hồ sơ nhưng diễn đạt đồng nghĩa ngoài regex (được hỏi bù qua Information Gain) |
| **Bịa / Nhận nhầm (FP)** | **2** | Nhận nhầm kỹ năng không có (tỷ lệ bịa = **3.4%**) |
| **Precision (Độ chính xác)** | **96.6%** | Tỷ lệ kỹ năng hệ thống báo có là đúng thật |
| **Recall (Độ phủ)** | **94.9%** | Tỷ lệ kỹ năng thực tế được trích xuất tự động |
| **F1-Score** | **95.7%** | Trung bình điều hòa giữa Precision và Recall |

## 2. Chi tiết từng hồ sơ (20 hồ sơ)

| ID | Nhóm hồ sơ | Chuẩn | Hệ thống trích | Đúng (TP) | Bỏ sót (FN) | Bịa (FP) |
| --- | --- | --- | --- | --- | --- | --- |
| `p01` | Backend IT | api, python, sql | api, design, python, sql | 3 | 0 | design |
| `p02` | AI / Machine Learning | api, ml, python | api, ml, python | 3 | 0 | 0 |
| `p03` | Marketing & Brand | content, pitch, research | content, pitch, research | 3 | 0 | 0 |
| `p04` | UI/UX Design | design, team | design, team | 2 | 0 | 0 |
| `p05` | Startup & Business | budget, pitch, research, team | budget, pitch, research, team | 4 | 0 | 0 |
| `p06` | Data Analyst | pitch, python, sql | pitch, python, sql | 3 | 0 | 0 |
| `p07` | Newbie (Năm 1) | team | team | 1 | 0 | 0 |
| `p08` | Fullstack / GraphQL | api, design, sql, team | api, design, sql, team | 4 | 0 | 0 |
| `p09` | Content & Social | budget, content, design | budget, content, design | 3 | 0 | 0 |
| `p10` | Deep Learning Researcher | ml, pitch, python | content, ml, pitch, python | 3 | 0 | content |
| `p11` | Prompt Injection Test (Security) | content, team | content, team | 2 | 0 | 0 |
| `p12` | Business Case Competitor | budget, pitch, research | budget, pitch, research | 3 | 0 | 0 |
| `p13` | Backend Django | api, python, sql, team | api, python, sql, team | 4 | 0 | 0 |
| `p14` | Product Designer (Synonym Edge Case) | design, pitch, research | design | 1 | pitch, research | 0 |
| `p15` | Finance & Event Lead (Synonym Edge Case) | budget, content, team | content, team | 2 | budget | 0 |
| `p16` | Flask Microservices | api, python, sql | api, python, sql | 3 | 0 | 0 |
| `p17` | AI Product Manager | budget, design, ml, pitch, research | budget, design, ml, pitch, research | 5 | 0 | 0 |
| `p18` | Marketing Intern (Mixed Negation) | content, research | content, research | 2 | 0 | 0 |
| `p19` | Data Science Competition | ml, pitch, python, sql, team | ml, pitch, python, sql, team | 5 | 0 | 0 |
| `p20` | Minimal / Empty Skills Profile | — | — | 0 | 0 | 0 |

## 3. Phân tích sai số & Ý nghĩa kiến trúc
- **Chặn phủ định & Prompt Injection (100% đạt)**: Các hồ sơ có câu phủ định (`p02`, `p04`, `p07`, `p10`, `p16`, `p18`) và prompt injection (`p11`) đều không bị nhận nhầm kỹ năng.
- **2 ca nhận nhầm / bịa (FP = 2, tỷ lệ 3.4%)** đến từ **đa nghĩa từ vựng tiếng Việt** trong regex thuần: *"thiết kế cơ sở dữ liệu"* (`p01`) trùng từ *"thiết kế"* của `design`, và *"viết bài báo khoa học"* (`p10`) trùng từ *"viết bài"* của `content`. Đây chính là lý do hệ thống luôn lưu **trích dẫn gốc (evidence quote)** và cho người dùng **xem/sửa qua Human-in-the-Loop** thay vì tin mù quáng vào trích xuất tự động.
- **3 ca bỏ sót (FN = 3)** rơi vào diễn đạt đồng nghĩa tự nhiên trong tiếng Việt (`p14`: *"trình bày sản phẩm trước hội đồng"* → `pitch`, *"phỏng vấn người dùng"* → `research`; `p15`: *"dự trù kinh phí"* → `budget`). Nhờ quy tắc **thiếu bằng chứng = `unknown`**, các kỹ năng này không bị phạt oan mà được thuật toán **Information Gain** hỏi bù trực tiếp người dùng (tối đa 3 câu).

## 4. Cách chạy lại kiểm chứng
```powershell
backend\.venv\Scripts\python.exe -m backend.eval_skills
```
