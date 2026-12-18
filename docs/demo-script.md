# Kịch bản Demo — Hustly AI Agent (HACK@HUSTLY 2026)

Thời lượng mục tiêu: **3 phút – 3 phút 30 giây**.  
Luồng cốt lõi: **Nhập yêu cầu → AI Agent tự chọn & gọi tool → Trả lời 1 câu hỏi thích ứng → Duyệt đề xuất (HITL) → Hồ sơ / Portfolio thay đổi ngay.**

---

## Chuẩn bị
1. Chạy frontend:
   ```powershell
   cd frontend
   npm run dev
   ```
   (Đảm bảo `VITE_USE_MOCK=true` nếu demo mock cục bộ, hoặc `VITE_USE_MOCK=false` khi backend Agent chạy tại `http://localhost:8000/api`.)
2. Mở trình duyệt tại `http://localhost:5173`.
3. Kiểm tra thanh đầu trang hiện nhãn **Dữ liệu giả lập** và **Mô phỏng hustlyspace — Không dùng logo thật**.

---

## Diễn biến 5 cảnh demo

### Cảnh 1: Khung hustlyspace mô phỏng & Quyền riêng tư (0:00 – 0:35)
- **Giới thiệu:** Đây là web app nền tối mô phỏng giao diện **hustlyspace** (`Home`, `Projects`, `Your Activities`) để demo **Hustly AI Agent** gắn ở góc phải dưới.
- **Chỉ vào cột trái (`Home`):** Hồ sơ sinh viên mẫu (**Hồ sơ IT — Nguyễn Quang Minh**) có sẵn Tên, Bio, Tribe, liên kết mạng xã hội, trường học, CV, Domain chuyên môn, Skillset (tối đa 5) và nút **Share profile**. Nhấn mạnh giới tính, quê quán, trường học **không dùng để chấm điểm**.
- **Chỉ vào mục Quyền đọc dữ liệu:** Hai checkbox cho phép Agent dùng `read_cv` và `analyze_github` + nút **Xóa toàn bộ dữ liệu phiên của tôi**.

### Cảnh 2: Nhập yêu cầu 1 → Agent gọi chuỗi tool tìm cuộc thi & Hỏi thích ứng (0:35 – 1:30)
- **Thao tác:** Bấm nút **Hustly AI Agent** ở góc phải dưới (hoặc bấm nút gợi ý **"Cuộc thi nào hợp với mình?"**).
- **Quan sát chuỗi tool đang chạy:** `get_profile` → `search_competitions` → `match_profile` → `select_question`.
- **Quan sát thẻ trả về:**
  - Thẻ gợi ý cuộc thi (`recommendation`) hiển thị điểm phù hợp, độ sẵn sàng, độ tin cậy, điểm mạnh, phần thiếu và bằng chứng kèm nguồn (`GitHub`, `BTC xác nhận`, `Tự khai`).
  - Thẻ câu hỏi thích ứng (`question`) với 4 nút bấm (`Đã làm thực tế`, `Mới học`, `Chưa`, `Bỏ qua`).
- **Thao tác:** Bấm nút **Đã làm thực tế** → Agent tự chạy lại `match_profile`, cập nhật điểm và độ sẵn sàng ngay lập tức.

### Cảnh 3: Nhập yêu cầu 2 → Chuỗi tool khác hẳn & Thẻ duyệt HITL (1:30 – 2:30)
- **Thao tác:** Bấm gợi ý **"Viết case study cho cuộc mình vừa thi"** (chứng minh 2 yêu cầu khác nhau dẫn tới 2 chuỗi tool hoàn toàn khác nhau).
- **Quan sát chuỗi tool:** `get_profile` → `analyze_github` → `draft_case_study` (viết + soát chống bịa, giữ đúng phạm vi *"Xây API bán hàng"*, không phóng đại thành *"hệ thống chịu tải lớn"*) → `publish_portfolio` (**DỪNG**, trạng thái `waiting_approval (HITL)`).
- **Quan sát Thẻ duyệt (HITL):**
  - Hiện rõ tên tool `publish_portfolio`, lý do, thời hạn duyệt và khung so sánh **Trước (`Before`)** vs **Sau (`After`)**.
  - Thử bấm **Sửa** 1 dòng nhận định (nhấn mạnh nội dung người dùng tự sửa sẽ gắn nguồn `self`), sau đó bấm **Duyệt bản đã sửa** (hoặc **Duyệt & Thực thi**).

### Cảnh 4: Portfolio trên trang nền thay đổi ngay sau khi duyệt (2:30 – 3:00)
- **Thao tác:** Thu gọn hoặc kéo mắt sang tab **Projects** trên thanh menu hustlyspace.
- **Kết quả:** Case Study vừa duyệt xuất hiện ngay trong mục **Portfolio Case Studies đã duyệt** kèm nhãn nguồn và `evidence_ids`.
- **Đối chứng Từ chối (tùy chọn 15 giây):** Gọi **"Lưu cuộc thi phù hợp nhất và đặt nhắc hạn"** → bấm **Từ chối** trên thẻ HITL → sang tab **Your Activities** xác nhận danh sách cuộc thi đã lưu **không thay đổi**.

### Cảnh 5: Đối chứng hồ sơ Marketing & Kết thúc (3:00 – 3:20)
- **Thao tác:** Bấm **Hồ sơ Marketing** trên thanh đầu trang → hỏi lại **"Cuộc thi nào hợp với mình?"** → thứ tự cuộc thi đổi sang nhóm Marketing & Business Case.
- **Kết luận:** Mọi hành động ghi hồ sơ/portfolio đều qua **HITL**, không tự đăng ký thi hay tự chia sẻ hồ sơ, và luôn có bằng chứng truy vết.

### Cảnh 6: Không gian làm việc nhóm (`Teammate`) & Điểm đóng góp (tùy chọn mở rộng, +1 phút)
- **Thao tác 1 (Ghép nhóm & quyền đọc CV):** Ở tab **Home**, bấm **Ghép nhóm** trên một cuộc thi → chuyển sang tab **Teammate**. Mời thêm thành viên (ví dụ **Trần Phương Lan**). Chỉ ra trạng thái **Chưa cho phép đọc CV** mặc định cho đến khi thành viên tự bật.
- **Thao tác 2 (Phân tích nhóm & lập kế hoạch qua duyệt):** Bấm **Phân tích nhóm & Lập kế hoạch** → Agent trả thẻ **Phân tích nhóm** (nêu rõ **Điểm mạnh** và **Phần còn thiếu** kèm bằng chứng) và thẻ duyệt **Lưu kế hoạch nhóm** → bấm **Duyệt & Thực thi** → Backlog tự động xuất hiện.
- **Thao tác 3 (Cập nhật tiến độ qua chat):** Nhập vào khung chat tiến độ (ví dụ: *"Mình đã làm xong thiết kế API"*) → Agent tạo thẻ duyệt xác nhận hoàn thành việc → bấm **Duyệt** → trạng thái việc đổi sang **Đã hoàn thành**.
- **Thao tác 4 (Nộp bài & Điểm đóng góp):** Nhập link bài nộp và bấm **Đánh dấu đã nộp bài** → bấm **Đề xuất điểm đóng góp** (chỉ tính khi nhóm hoàn thành đủ ≥ 3 việc, nếu thiếu ghi **Chưa đủ dữ liệu**) → duyệt đưa vào hồ sơ → quay lại **Home** / **Projects** thấy mục đóng góp gắn nhãn **Nhóm xác nhận** kèm số việc làm cơ sở.
