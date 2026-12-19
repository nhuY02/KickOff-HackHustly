# DESIGN.md — Hustly AI Agent (hustlyspace demo)

Quyết định thiết kế được chốt theo skill `ui-ux` (`evondev/evondevKit`) và `UI_REFINE.md`.

## Phong cách & Bộ mặt
- **Hướng**: **Light Warm Editorial** — nền sáng kem thoáng mắt, **một màu nhấn xanh lá đậm** (`#2F6B4F`), không gradient, không glow, tối đa 1 lớp container.
- **Lý do**: Ứng dụng đồng hành thi đấu & xây dựng portfolio cho sinh viên cần cảm giác sáng, rõ ràng, dễ đọc lâu và hoàn toàn thoát khỏi diện mạo "template AI" tối/tím.
- **Giữ nguyên**: logic, state, hook, API, route, event handler, dữ liệu và banner `Dữ liệu giả lập`.

## Token chính (`frontend/src/index.css`)
- **Bề mặt**: `--bg: #F7F5EF`, `--surface: #FFFFFF`, `--surface-muted: #EFECE4`
- **Viền**: `--border: #DAD5C9`, `--border-strong: #C5BFAF`
- **Chữ**: `--text: #1F2420`, `--text-muted: #5C645D` (đạt WCAG AA ≥ 4.5:1 trên `--bg` và `--surface`)
- **Màu nhấn duy nhất**: `--accent: #2F6B4F`, `--accent-hover: #255740`, `--accent-text: #FFFFFF`, `--accent-soft: #E3EEE8`
- **Trạng thái thật**: `--warning: #B26B00` (nền `#F9F0DE`), `--danger: #B3402F` (nền `#F9EAE7`), `--success: #2F6B4F` (nền `#E3EEE8`)
- **Bo góc**: `--radius-sm: 6px`, `--radius-md: 8px`, `--radius-lg: 10px`
- **Khoảng cách**: thang cố định `4 / 8 / 12 / 16 / 24 / 32px`
- **Font**: heading `Bricolage Grotesque`, body `Be Vietnam Pro`, số liệu/mã `JetBrains Mono` (`tabular-nums`)
- **Thang 4 cỡ chữ**: `--fs-xs: 12px`, `--fs-sm: 14px`, `--fs-md: 17px`, `--fs-lg: 22px`
- **Thanh cuộn**: 4px tự ẩn theo `ui-ux` `tokens.css` (chỉ hiện mờ khi rê hoặc cuộn).

## Quy ước component & cấu trúc
- **Tối đa 1 lớp container**: không card-in-card. Sidebar hồ sơ liền nền `--bg` với đường kẻ dọc phải và các đường kẻ ngang mảnh.
- **Thứ bậc trên Home**: chỉ **1 khối nổi nền đặc trắng** là **Hustly AI Agent** (`.card-hero`). Danh sách cuộc thi dạng hàng phẳng (`.editorial-row`) ngăn bằng hairline divider.
- **Hạn nộp / Giải thưởng**: 2 dòng key–value căn trái/phải (`.kv-rows`), `tabular-nums`, không hộp con.
- **Thanh điều hướng (Topnav)**: bỏ khung bao; trạng thái đang chọn dùng `border-bottom: 2px solid var(--accent)` + chữ đậm.
- **Pill / Tag / Skill**: pill chỉ dùng cho trạng thái thật (`Dữ liệu giả lập`, `Đã duyệt`, `Chờ duyệt`, `Đã nộp bài`...). Banner `Dữ liệu giả lập` dùng `--warning` trên nền nhạt. Tag cuộc thi, chuyên môn và kỹ năng là chữ thường ngăn `·`. `Mục tiêu tham gia`: đã chọn nền đặc `--accent`, chưa chọn chữ thường gạch chân hover.
- **Icon**: bỏ `Sparkles` và icon trang trí đầu dòng thông tin. Giữ icon ở nút hành động và thông báo.
- **Nút hành động**: mỗi khối chỉ 1 nút `primary`; các nút lặp trên danh sách cuộc thi dùng `secondary`/`ghost`.
- **Nút chat nổi**: tab nhỏ gọn gắn mép phải (`MessageSquare` + `AI Agent`), nền đặc `--accent`, chữ `--accent-text`.

## Giả định tự chốt
- Dùng bảng màu **nền sáng kem `#F7F5EF` + accent xanh lá đậm `#2F6B4F`** đúng theo `UI_REFINE.md`, `color-scheme: light`.
- Giữ tiếng Việt, nhãn nút và banner `Dữ liệu giả lập`; chỉ rút gọn tiêu đề hero bớt giọng marketing.
- Chạy chế độ **dựng lại theo gu skill, bỏ wireframe** để giữ nguyên khung chức năng và luồng HITL của ứng dụng.
