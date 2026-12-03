# Báo cáo cuối ca — Lễ tân, Sale và PT

## Phạm vi đã triển khai

Mở **Báo cáo → Báo cáo cuối ca** (`/reports/end-of-shift`). Ca Lễ tân, Sale và PT đã kết thúc mới lập được báo cáo. Ngày nghiệp vụ lấy từ ca, theo ngày bắt đầu ở UTC+7. Không tạo ca hoặc báo cáo lịch sử giả từ đơn cũ.

- **Lễ tân:** chủ ca lưu nháp/gửi từng phần Tiền, Hàng hóa, Hồ sơ. OM/Admin/Quản lý đọc Tiền và Hàng hóa; Admin đọc và duyệt Hồ sơ. Kế toán chỉ đọc Tiền.
- **Sale:** xác nhận nguồn thành tích tự tổng hợp ở Doanh thu Sale và Hợp đồng Sale. SM/Admin/Quản lý duyệt.
- **PT:** xác nhận nguồn tự tổng hợp ở Buổi tập PT và Doanh thu PT. PM/Admin/Quản lý duyệt.
- Không tự duyệt báo cáo của mình.
- Quyền kiểm tra ở server, theo DB cơ sở. Hồ sơ khách và lịch sử hồ sơ được loại khỏi phản hồi cho OM/Kế toán, không chỉ ẩn ở UI.
- Không có nút duyệt tất cả. Show PT, bảng công, KPI và phiếu lương thuộc các giai đoạn sau.

## Ba lớp trạng thái

Mỗi phần có ba lớp độc lập:

1. Gửi/duyệt: `draft` → `submitted` → `confirmed`; quản lý có thể chuyển phần đã gửi/xác nhận sang `needs_changes`.
2. Đối chiếu: `pending`, `matched`, `difference`, do server tính từ số khai báo và bản nguồn được giữ.
3. Xử lý chênh lệch: chỉ tồn tại khi `difference`; `open`, `investigating`, `resolved`.

Một phần có thể **Đã xác nhận + Có chênh lệch**. Xác nhận không biến số liệu thành khớp. Phần thiếu dữ liệu đối chiếu chưa được xác nhận. Xử lý xong cần kết quả, lý do, chứng từ; giữ nguyên số lệch ban đầu. Ghi nhận bồi hoàn/điều chỉnh chỉ là kết quả có chứng từ, không tự trừ lương, chuyển tiền hay sửa tồn.

Sau khi gửi, chủ ca không sửa trực tiếp. Người duyệt yêu cầu bổ sung; lần lưu/gửi lại cần lý do. Mỗi thao tác tạo `ShiftReportEvent` chỉ ghi thêm với toàn bộ bản báo cáo tại lúc đó, người, thời điểm và phiên bản. Head `ShiftReport` dùng CAS; cùng phiên bản chỉ một thao tác ghi thành công. Khóa thao tác duy nhất trả kết quả cũ khi gửi lại đúng nội dung, từ chối nội dung khác.

## Tiền

- Tự tổng hợp các nguồn **đã gắn ca**: đơn tạo, tiền mặt nhận, ngân hàng nhận, khoản hoàn và xác nhận thủ công. Có danh sách mã nguồn/mã đơn để rà soát.
- Tiền mặt kỳ vọng = tiền quỹ đầu ca + tiền mặt POS nhận trong ca. Thu/chi ngoài POS chưa có sổ quỹ trong giai đoạn này; phải giải trình riêng, không tự điều chỉnh nguồn cho khớp.
- Chuyển khoản ròng = khoản ngân hàng nhận − khoản hoàn đã ghi nhận. Chủ ca khai số ròng trên sao kê hoặc đánh dấu chưa đủ sao kê. Số ròng có thể âm. Xác nhận thủ công chưa phải tiền ngân hàng đã nhận.
- Giá trị đơn, tiền nhận và xác nhận thủ công không cộng chung thành doanh thu. QR trả sau ca vẫn theo ca nhận tiền của 1b.
- Các ca chồng giờ cùng quầy chưa được kết luận khớp tiền từng người, trừ khi khai rõ quản lý quỹ riêng kèm chứng từ. Không quy tự động thiếu tiền của quầy chung cho một nhân viên.
- Bàn giao lưu người giao (chủ ca), người nhận được chỉ định, số tiền và chứng từ. Chỉ người nhận xác nhận đã nhận; thao tác duyệt báo cáo không thay cho nhận tiền. Bàn giao đã nhận không sửa lại trong bản bổ sung; xác nhận nhận và số tiền cũ vẫn được giữ.

Hàng đợi Ngoài ca vẫn ở trang Bán hàng → Ca vận hành. Báo cáo không kéo các nguồn ngoài ca vào ca gần nhất và không khẳng định số đã gắn ca là toàn bộ tiền cơ sở.

## Hàng hóa

- Bảng sản phẩm tự lấy từ các đơn đã gắn ca tạo đơn, phân loại số lượng theo trạng thái đơn tại thời điểm tổng hợp và giữ mã đơn tham chiếu. QR có thể thanh toán sau ca; đây không phải chứng nhận hàng đã giao trong ca.
- Kiểm kê chọn sản phẩm + vị trí + giờ đếm thực tế + số đếm. Giờ đếm có múi giờ, từ lúc kết ca và sau khai mở, không nằm trong tương lai. Tối đa 100 dòng; cấm trùng cặp sản phẩm/vị trí.
- Tồn kỳ vọng là tổng `physicalDelta` của sổ từ khai mở tới đúng mốc đếm. Biến động sau kết ca nhưng trước đếm được tính; sau đếm không được tính. Hàng đang giữ vẫn thuộc tồn vật lý, `reservedDelta` hiển thị riêng.
- Giữ dấu vết tập dòng sổ làm căn cứ. Dòng ghi sau nhưng có giờ phát sinh trước mốc đếm làm bản cũ bị đánh dấu nguồn thay đổi; không sửa bản cũ.
- Chưa khai mở, còn outbox chưa ghi, tồn sai bất biến hoặc chưa có dòng đếm thì `pending`; không lấy tồn hiện tại để giả làm tồn quá khứ. Sổ vẫn ở chế độ hiện có, không tự chuyển chính thức.
- Xác nhận chỉ cho các dòng được đếm, không phải toàn bộ kho. Tồn tại vị trí dùng chung không tự quy thành bồi hoàn của chủ ca. Báo cáo không phát sinh phiếu điều chỉnh kho; dùng quy trình kho có chứng từ hiện có.

## Hồ sơ

- Chủ ca tạo phiếu `PendingShiftContract` có mã tạm duy nhất và mã hồ sơ giấy duy nhất trong cơ sở: khách, điện thoại, giá trị, khoản thu khai báo, ảnh/link/mã chứng từ và ghi chú. Phiếu không tạo hợp đồng, hóa đơn hoặc doanh thu.
- Hồ sơ sai được bổ sung khi phần Hồ sơ còn nháp/cần bổ sung; cần lý do và phiên bản. `ShiftContractAmendmentEvent` giữ cả trước/sau, mã tạm không đổi. Hồ sơ đã liên kết không sửa/ghi đè.
- Admin nhập hợp đồng bằng luồng hợp đồng hiện có, sau đó liên kết với `CustomerPackage` tại cùng cơ sở. Phải có mã hợp đồng chính thức, cùng điện thoại khách và đúng giá trị; một hợp đồng chỉ liên kết một phiếu. `ShiftContractLinkEvent` giữ mã hợp đồng, người, lý do, chứng từ và thời điểm. Không tạo hợp đồng rời lần thứ hai.
- Khi đọc/duyệt, kiểm tra lại hợp đồng chính thức và khách. Hợp đồng/khách mất hoặc thay đổi làm nguồn bị đánh dấu thay đổi, không tiếp tục coi liên kết cũ là đã khớp chỉ vì còn mã ID.
- Phần Hồ sơ tự lấy tất cả phiếu của ca. Chưa liên kết hết thì `pending`. Không có hồ sơ cần khai rõ; khai không có nhưng hệ thống có phiếu thì `difference`.
- Admin liên kết sau bản gửi làm nguồn thay đổi; phải yêu cầu bổ sung và gửi lại bản đối chiếu trước xác nhận. Hiện chỉ cảnh báo/chờ xử lý, không chặn ca khác.

## Sale và PT

- Sale lấy doanh thu thành tích từ `Commission` đang hoạt động của chính Sale trong khoảng ca; hợp đồng lấy từ `CustomerPackage.assignedStaff` tạo trong ca. Danh sách luôn kèm mã tham chiếu. Đây là dữ liệu thành tích, **không cộng lại** vào doanh thu cơ sở.
- PT lấy buổi tập hoàn thành/đã hủy từ `WorkoutSession` của chính PT trong khoảng ca, và doanh thu thành tích từ `Commission` PT đang hoạt động. Hệ thống hiện chưa có nguồn Show PT riêng, nên chỉ hiển thị cảnh báo thiếu nguồn thay vì cho nhập số thủ công.
- Nhân viên chỉ xác nhận đã kiểm tra nguồn tự tổng hợp. Khi nguồn thay đổi sau gửi, bản đã gửi vẫn giữ nguyên và quản lý phải yêu cầu bổ sung trước khi xác nhận lại.

## Nguồn thay đổi sau gửi

Đọc báo cáo hiển thị bản giữ nguyên và nguồn hiện tại riêng. Duyệt/xử lý chênh lệch kiểm tra lại fingerprint nguồn trong transaction. Nếu đã đổi thì trả `REPORT_BASIS_CHANGED`; người duyệt yêu cầu bổ sung, nhân viên xác nhận lại. Cả bản cũ, kết quả duyệt cũ và lý do được giữ. Các thao tác ghi dùng thứ tự khóa Kho → Ca, cùng giao dịch replica set với head và lịch sử, không gọi dịch vụ ngoài trong transaction.

## API

Prefix `/api/v1/shift-reports`, đều xác thực và theo cơ sở:

| Phương thức/đường dẫn | Nội dung |
| --- | --- |
| GET `/shifts?view=mine\|all&date=YYYY-MM-DD&page=1` | Ca Lễ tân, Sale, PT đã đóng mà người gọi có quyền xem, trạng thái từng phần, 30 ca/trang |
| GET `/options` | Sản phẩm/vị trí/người nhận bàn giao cho luồng Lễ tân; các role Sale/PT nhận danh sách rỗng |
| GET `/:shiftId` | Bản báo cáo, nguồn hiện tại, cờ nguồn đổi, 50 thao tác gần nhất và lịch sử hồ sơ theo quyền |
| POST `/:shiftId/actions` | `expectedVersion`, `operationKey`, `section`, `action`, nội dung/lý do/chứng từ |
| POST `/:shiftId/documents` | Tạo phiếu chờ nhập |
| POST `/documents/:id/amend` | Bổ sung hồ sơ có phiên bản và lý do |
| GET `/:shiftId/contracts` | Admin tìm hợp đồng từ điện thoại của phiếu trong ca |
| POST `/documents/:id/link` | Admin liên kết hợp đồng một lần có phiên bản/chứng từ |

Các action: `save`, `submit`, `request_changes`, `confirm`, `start_resolution`, `resolve`, `accept_handover`. Lưu/gửi luôn tính lại nguồn và trạng thái từ server; client không đặt trạng thái khớp hoặc người duyệt.

## Kiểm chứng

`tests/shiftReports.test.js` dùng MongoDB replica set tạm: tiền POS/quỹ, chênh lệch và xử lý, giữ phiên bản, tranh chấp CAS, nguồn đến muộn, giờ kiểm kê và biến động sau ca, outbox chậm, quyền từng phần/cơ sở, mã hồ sơ trùng, bổ sung/liên kết hợp đồng, bàn giao, quỹ chung khi ca chồng giờ, Sale/PT và nguồn thay đổi sau gửi. Không dùng DB vận hành thật.

Ngày 02/12/2026: riêng bộ báo cáo đạt 21/21. Báo cáo lập khi kho chưa khai mở vẫn đọc được sau khai mở; không dùng sổ mới dựng lại tồn ở mốc đếm cũ.

Giao diện kiểm tra với API giả lập: gửi từng phần, dòng kiểm kê, tạo/bổ sung phiếu, quản lý duyệt, Admin liên kết, sáng/tối và 375px/desktop. Probe đã được đối chiếu bằng ảnh: trường ngày/giờ dùng component native đang có trong hệ thống; viền/scrollbar giữ token chung. Các cảnh báo sidebar/header nằm ngoài phạm vi. Nhãn bắt buộc, checkbox và phân trang được chỉnh trong phạm vi màn mới. Nội dung dài cuộn trong modal, không tràn ngang.
