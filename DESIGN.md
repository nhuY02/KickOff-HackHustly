# DESIGN.md — Hustly AI Agent (hustlyspace demo)

Quyết định thiết kế được chốt theo skill `ui-ux` (`evondev/evondevKit`) và `UI_REFINE.md`.

## Phong cách & Bộ mặt
- **Hướng**: **Dark Warm Editorial** (tối ấm trung tính thay cho navy mặc định, 1 màu nhấn amber duy nhất, không gradient, không glow).
- **Lý do**: Ứng dụng đồng hành thi đấu & xây dựng portfolio cho sinh viên cần giữ sự tập trung vào nội dung hồ sơ, điều kiện cuộc thi và đề xuất HITL, đồng thời loại bỏ hoàn toàn dấu hiệu "template AI" (navy + indigo + sparkle + pill tràn lan + card lồng card).
- **Giữ nguyên**: logic, state, hook, API, route, event handler, dữ liệu và banner `Dữ liệu giả lập`.

## Token chính (`frontend/src/index.css`)
- **Bề mặt**: `--bg: #141413`, `--surface: #1c1b19`, `--surface-raised: #242320`, `--surface-overlay: #282723`
- **Viền**: `--border: rgba(236, 233, 226, 0.10)`, `--border-strong: rgba(236, 233, 226, 0.18)`
- **Chữ**: `--text: #ece9e2`, `--text-muted: #a9a59b` (đạt WCAG AA ≥ 4.5:1 trên cả `--bg` và `--surface`)
- **Màu nhấn duy nhất**: `--accent: #d9a441`, `--accent-hover: #e5b35a`, `--accent-text: #1a1608`
- **Trạng thái thật**: `--success: #7fb685`, `--warning: #e5a93b`, `--danger: #e07a68`
- **Bo góc**: `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 10px`
- **Khoảng cách**: thang cố định `4 / 8 / 12 / 16 / 24 / 32px`
- **Font**: heading `Bricolage Grotesque`, body `Be Vietnam Pro`, số liệu/mã `JetBrains Mono` (`tabular-nums`)
- **Thang 4 cỡ chữ**: `--fs-xs: 12px`, `--fs-sm: 14px`, `--fs-md: 17px`, `--fs-lg: 22px`
- **Thanh cuộn**: 4px tự ẩn theo `ui-ux` `tokens.css` (chỉ hiện mờ khi rê hoặc cuộn).

## Quy ước component & cấu trúc
- **Tối đa 1 lớp container**: bỏ card-in-card. Sidebar hồ sơ liền nền `--bg` với đường kẻ dọc phải và các đường kẻ ngang mảnh.
- **Thứ bậc trên Home**: chỉ **1 khối nổi nền đặc** là **Hustly AI Agent** (`.card-hero`). Danh sách cuộc thi dạng hàng phẳng (`.editorial-row`) ngăn bằng hairline divider.
- **Hạn nộp / Giải thưởng**: 2 dòng key–value căn trái/phải (`.kv-rows`), `tabular-nums`, không hộp con.
- **Thanh điều hướng (Topnav)**: bỏ khung bao; trạng thái đang chọn dùng `border-bottom: 2px solid var(--accent)` + chữ đậm.
- **Pill / Tag / Skill**: pill chỉ dùng cho trạng thái thật (`Dữ liệu giả lập`, `Đã duyệt`, `Chờ duyệt`, `Đã nộp bài`...). Tag cuộc thi, chuyên môn và kỹ năng là chữ thường ngăn `·`. `Mục tiêu tham gia`: đã chọn nền đặc `--accent`, chưa chọn chữ thường gạch chân khi hover.
- **Icon**: bỏ `Sparkles` và icon trang trí đầu dòng thông tin (trường, tỉnh, giới tính, CV, hạn nộp, giải thưởng). Giữ icon trên nút hành động và thông báo.
- **Nút hành động**: mỗi khối chỉ 1 nút `primary`; các nút lặp trên danh sách cuộc thi dùng `secondary`/`ghost`.
- **Nút chat nổi**: tab nhỏ gọn gắn mép phải (`MessageSquare` + `AI Agent`), nền đặc `--accent`, chữ `--accent-text`.

## Giả định tự chốt
- Giữ nền tối (ấm `#141413`) vì giao diện gốc của sản phẩm là dark mode; chỉ bỏ tông navy và tím/indigo.
- Giữ tiếng Việt và nhãn nút cũ, chỉ rút gọn câu tiêu đề hero để bớt giọng marketing.
- Dùng `ui-ux` chế độ **dựng lại theo gu skill, bỏ wireframe** — giữ nguyên toàn bộ khung chức năng và luồng HITL của ứng dụng.
