# DESIGN.md — Hustly AI Agent (hustlyspace demo)

Quyết định thiết kế được chốt theo skill `ui-ux` (`evondev/evondevKit`) và `UI_REFINE.md`.

## Phong cách & Nguyên tắc
- **Hướng**: **Light Editorial, 2 tầng bề mặt rõ ràng** — sáng, thoáng, dễ quét mắt, không trang trí thừa nhưng giữ cấu trúc card rõ ràng.
- **Lý do**: Phiên bản phẳng quá mức làm mất thứ bậc thị giác. Giữ đúng 2 tầng `--bg` → `--surface` (viền `1px --border`, bo `10px`, padding `24px`) giúp mỗi khối có ranh giới mạch lạc mà không bị "card trong card".
- **Giữ nguyên**: layout gốc (sidebar trái + nội dung phải + **lưới cuộc thi 2 cột**), toàn bộ logic, state, hook, API, route, event handler, dữ liệu và banner `Dữ liệu giả lập`.

## Token chính (`frontend/src/index.css`)
- **Màu**:
  - `--bg: #F4F2EC` (nền trang)
  - `--surface: #FFFFFF` (card)
  - `--surface-muted: #ECE9E0` (hover, nền phụ, logo `HS`, avatar)
  - `--border: #D9D4C7`
  - `--text: #1B201C` (chữ chính & thân bài)
  - `--text-muted: #55605A` (chỉ nhãn & meta, đạt WCAG AA)
  - `--accent: #2F6B4F`, `--accent-hover: #255740`, `--accent-text: #FFFFFF`, `--accent-soft: #E1EDE6`
  - `--warning: #B26B00`, `--warning-text: #8A5200`, `--danger: #B3402F`
- **Chữ**: **1 họ font duy nhất** `Be Vietnam Pro` (mã/số dùng `JetBrains Mono` / `tabular-nums`).
- **4 cỡ chữ**: `--fs-xs: 13px` (meta/nhãn), `--fs-sm: 15px` (thân bài, `line-height: 1.6`), `--fs-md: 19px` (tiêu đề section & card), `--fs-lg: 28px` (tiêu đề trang/hero).
- **Bo góc & khoảng cách**: nút/input `6px`, card `10px`, thang spacing `4 / 8 / 12 / 16 / 24 / 32px`.
- **Thanh cuộn**: 4px tự ẩn theo `ui-ux` `tokens.css`.

## Cấu trúc màn Home
- **Sidebar hồ sơ**: 1 card trắng duy nhất; avatar `56px` nền `--surface-muted`; thông tin dạng hàng nhãn–giá trị (`Trường`, `Khu vực`, `Giới tính`, `Ngày sinh`), không icon trang trí đầu dòng.
- **Khối Hustly AI Agent**: nền `--accent-soft` không viền, tiêu đề `28px/700`, 1 nút primary + 1 nút secondary (`40px`).
- **Danh sách cuộc thi**: **lưới 2 cột**, card `--surface` đồng chiều cao; thứ tự: tag (`·`) → tiêu đề `19px/600` → 2 hàng key–value (`Hạn nộp` nổi bật + `Giải thưởng`, giá trị `--text` 600, `tabular-nums`) → đường kẻ mảnh → hàng nút (`Xem mình còn thiếu gì?` secondary + `Ghép nhóm` text button).
- **Mục tiêu tham gia**: đã chọn nền `--accent-soft` + chữ `--accent` đậm; chưa chọn viền `--border`.
- **Thanh điều hướng**: không khung bao; active gạch chân `--accent` + chữ `--text` đậm.
- **Logo `HS` & avatar**: dùng `--text` / `--surface-muted` (không tô xanh accent).
- **Nút chat nổi**: tab nhỏ gắn mép phải (`MessageSquare` + `AI Agent`), nền đặc `--accent`, chữ `--accent-text`.

## Giả định tự chốt
- Dùng đúng bảng màu sáng `#F4F2EC` + `#2F6B4F` và giữ nguyên layout 2 cột của `UI_REFINE.md`.
- Giữ `--warning-text: #8A5200` trên nền cảnh báo nhạt để nhãn `Dữ liệu giả lập` đạt chuẩn tương phản WCAG AA (`≥ 4.5:1`).
- Bỏ wireframe; giữ nguyên toàn bộ luồng nghiệp vụ và HITL.
