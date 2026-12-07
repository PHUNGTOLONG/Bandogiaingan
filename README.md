# CSDL & Cổng Công Khai Giải Ngân Vốn Đầu Tư Công — Tỉnh Quảng Ngãi

Hệ thống Cơ sở dữ liệu (SQLite) và Cổng thông tin công khai các chủ đầu tư có tỷ lệ giải ngân thấp hơn bình quân chung của cả nước theo từng thời điểm (tỷ lệ bình quân cả nước do người dùng nhập động hoặc lưu làm mốc chính thức theo từng kỳ báo cáo).

Dữ liệu khởi tạo được bóc tách, chuẩn hóa và kiểm toán đầy đủ từ **Phụ lục 1, 2, 3, 4 kèm theo Báo cáo số 905/BC-STC ngày 04/12/2026 của Sở Tài chính tỉnh Quảng Ngãi** (kỳ `30/11/2026` và mốc đối chiếu `31/10/2026`).

## Khởi chạy nhanh (Không cần cài đặt thêm thư viện)

Yêu cầu: **Node.js v24+** (sử dụng sẵn module `node:sqlite` và `node:http`).

```bash
# 1. Khởi chạy Web App + REST API (tự động khởi tạo & nạp CSDL nếu chưa có)
npm start
```

Mở trình duyệt tại: **http://127.0.0.1:3001**

## Các lệnh hữu ích

- `npm run db:seed` — Khởi tạo lại CSDL `data/bandoso_giai_ngan.db` từ bộ dữ liệu gốc Báo cáo `905/BC-STC`.
- `npm run test:db` — Kiểm toán đối chiếu tổng hợp CSDL với số liệu trong PDF gốc.
- `npm run test:api` — Chạy bộ kiểm thử tự động toàn bộ API, tính toán công khai, lưu mốc và xuất Excel/CSV.

## Cấu trúc thư mục

- `db/schema.sql` — Lược đồ CSDL quan hệ chuẩn hóa (`investors`, `investor_aliases`, `reporting_periods`, `benchmark_configs`, `disbursement_records`, `carryover_records`, `fund_summaries`, `import_logs`).
- `db/seed-data/` — Dữ liệu bóc tách chuẩn hóa 4 Phụ lục (113 chủ đầu tư chuẩn, 2 kỳ báo cáo, 30 dòng Phụ lục 1, 109 dòng Phụ lục 2+3, 100 đơn vị Phụ lục 4).
- `server/` — REST API, engine tính toán động theo tỷ lệ người dùng nhập, bộ phân tích & kiểm tra nhập liệu từ CSV/Excel, và trình xuất Excel (`.xls`) / CSV.
- `public/` — Giao diện Web công khai (bộ lọc động theo thời điểm & tỷ lệ bình quân cả nước, biểu đồ SVG tương tác, bảng công khai, lịch sử từng chủ đầu tư qua các kỳ, quản lý kỳ & nhập liệu mới).
- `data/bandoso_giai_ngan.db` — File CSDL SQLite thực tế.
