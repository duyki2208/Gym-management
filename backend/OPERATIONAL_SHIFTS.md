# Ca vận hành POS — bước 1b

## Sử dụng

- Trang Bán hàng có nút **Ca vận hành**: Ca của tôi, Ca tại cơ sở, Ngoài ca, Mở ca và Quầy tùy quyền.
- Trong đơn hàng mới, chọn **Ca tạo đơn** của chính mình. Không tự chọn một ca chỉ vì giờ trùng hoặc chỉ có một ca đang mở.
- **Mở ca nhanh** ngay trong POS mở ca của người đang đăng nhập rồi chọn đúng ca vừa tạo; không cần bỏ giỏ hàng.
- Khi chọn Ngoài ca trên giao diện mới, cần lý do và quầy. Client cũ thiếu lựa chọn không bị tự gán ca; nguồn được ghi rõ thiếu lựa chọn để OM kiểm tra.
- Kết ca lưu một bản tổng hợp ban đầu. Kết ca không phải phê duyệt tiền/hàng/hồ sơ và không phải chấm công hay tính lương.
- OM/Admin/Quản lý có thể mở/kết ca thay, nhưng kết ca thay phải có lý do. Kế toán được đọc các ca, không được kết ca hoặc phân bổ thay.
- Quầy vận hành là phạm vi ghi giao dịch. Quầy không tự chuyển hàng hay thay thế vị trí kho của 1a.

## Thời gian và tiền

- Giờ mở/đóng do server ghi; không có API mở lùi hoặc sửa giờ ca đã lưu.
- Ngày nghiệp vụ là ngày bắt đầu theo UTC+7. Ca qua nửa đêm vẫn giữ ngày bắt đầu.
- Tiền quỹ đầu ca được lưu riêng, không cộng vào giá trị bán hoặc tiền ngân hàng nhận.
- Ca có thể chồng giờ. Mỗi đơn POS gắn ca do người bán chọn, kiểm tra chủ ca/quầy/trạng thái tại server trong cùng transaction với đơn và tồn.
- Ranh giới ca: `openedAt <= occurredAt < closedAt`. Ca đang mở chưa có mốc kết thúc; người dùng/OM phải quản lý việc kết ca, không tự đóng ca để sửa số liệu.
- Ca tạo đơn được giữ riêng với ca nhận tiền. Đơn QR trả tiền sau ca có thể gắn khoản nhận sang ca khác; không kéo tiền về ca tạo đơn.
- Nhận ngân hàng tự gắn ca chỉ khi có giờ hợp lệ, biết quầy, và đúng một ca đủ điều kiện tại thời điểm đó. Có thể là ca đã đóng nếu webhook đến muộn; bản kết ca ban đầu không bị sửa.
- Nguồn giờ được chấp nhận: ISO có `Z`/offset hoặc `YYYY-MM-DD HH:mm:ss` theo giờ Việt Nam. Ngày tràn lịch, giờ tương lai, thiếu hoặc không hiểu định dạng đều đánh dấu chưa xác minh; không đoán là giờ ca hiện tại.
- Với giờ chưa xác minh, mốc lưu ban đầu là giờ hệ thống tiếp nhận, **không phải khẳng định giờ tiền về ngân hàng**. Giao dịch chờ OM xác minh trước khi phân bổ.
- Ca nhận khoản ngân hàng toàn quầy phải thuộc người có quyền POS toàn cơ sở theo cấu hình quyền hiện tại, hoặc người phụ trách chính đơn đó. Mở ca cá nhân không cho Sale/PT tự nhận dữ liệu ngân hàng của các đơn ngoài quyền. Khi nhiều ca đủ điều kiện cùng phù hợp, để ngoài ca.
- Xác nhận thủ công là sự kiện riêng, chưa phải khoản tiền ngân hàng đã nhận. Không cộng giá trị đơn tạo, xác nhận thủ công và tiền nhận để thành doanh thu.
- Khoản hoàn đã thực hiện có sự kiện riêng theo thời điểm chứng từ khai; không tạo thêm doanh thu hay tự gửi tiền.

## Dữ liệu và bất biến

Các model theo DB cơ sở:

| Model | Mục đích |
| --- | --- |
| `PosCounter` | Mã/tên quầy, mã duy nhất trong cơ sở |
| `OperationalShift` | Người trực, vai trò/tên lưu lúc mở, quầy, ngày nghiệp vụ, giờ mở/đóng, tiền đầu ca, khóa thao tác |
| `ShiftTrackingControl` | Mốc bắt đầu theo dõi, tạo nguyên tử khi mở ca/ghi đơn mới; không suy trạng thái từ lịch làm việc |
| `ShiftFence` | Điều phối ghi nguồn, mở/đóng ca và phân bổ theo cơ sở |
| `ShiftEvent` | Nguồn chỉ ghi thêm: tạo đơn, nhận tiền mặt, ngân hàng, xác nhận thủ công, ghi hoàn |
| `ShiftEventLink` | Phân bổ hiện tại và phiên bản, giờ sau xác minh; trạng thái ngoài ca/đã gán/ngoài ca đã xác minh |
| `ShiftAllocation` | Lịch sử chỉ ghi thêm: trước/sau, người, lý do, chứng từ, giờ gốc/giờ xác minh |
| `ShiftClosingSnapshot` | Bản kết ca chỉ ghi thêm, số liệu và phiên bản các liên kết được dùng khi kết ca |

- `SaleOrder.creationShiftId` là ca chọn lúc tạo, không sửa âm thầm khi quản lý phân bổ lại. Cách nhìn hiện tại lấy từ liên kết sự kiện có lịch sử.
- `cashReceiptShiftId` là liên kết ban đầu của khoản tiền mặt; ngân hàng có từng observation/shift event riêng, không ép nhiều lần nhận vào một trường duy nhất.
- `operationalTrackingVersion=1` trên đơn mới. Không tự tạo lại sự kiện bán cũ từ `createdAt`/`paidAt`.
- Số dư kho không cần khai mở để dùng ca. Sau mốc theo dõi ca, nguồn ngân hàng mới của đơn cũ vẫn có thể xuất hiện ngoài ca/quầy chưa biết; không sửa ngược ca tạo của đơn cũ.
- Đơn/nguồn tiền và liên kết ca dùng cùng transaction. Tranh chấp kết ca/bán hàng hoặc phân bổ chỉ commit một kết quả hợp lệ, không để tồn bị trừ mà liên kết mất.
- Khóa nguồn và khóa mở/kết/phân bổ có chỉ mục duy nhất. Gửi lại cùng nội dung trả kết quả đã lưu; khác nội dung cùng khóa bị chặn.
- Giờ/thông tin mở ca không sửa qua model/API; ca không xóa thật và không tự mở lại. Model chỉ cho đóng một lần bằng chuyển trạng thái có điều kiện. Quyền DB vẫn cần kiểm soát ngoài ứng dụng.
- Khi có giao dịch đến muộn, chuyển ra khỏi ca đã đóng hoặc phân bổ lại sau kết ca: số hiện tại và bản kết ca ban đầu được tách; hiển thị số thay đổi sau kết ca. Không cập nhật đè snapshot.
- Tiền tổng hợp có kiểm tra số nguyên an toàn; một ca trên 10.000 liên kết cần luồng kết ca theo lô, không âm thầm cắt số liệu.

## Giao dịch ngoài ca

Nguyên nhân gồm thiếu lựa chọn ca, khai báo ngoài ca, thiếu quầy, giờ ngân hàng chưa xác minh, không có ca, nhiều ca chồng giờ hoặc không có ca đủ quyền nhận khoản đó.

- Người có quyền xem toàn bộ đọc hàng đợi; chỉ OM/Admin/Quản lý phân bổ hoặc xác nhận ngoài ca.
- Gán ca cần đúng quầy, giờ nằm trong ca, phiên bản hiện tại, lý do và chứng từ. Giờ gốc không bị sửa.
- Với ngân hàng chưa rõ giờ, phải xác minh giờ có múi giờ trước khi gán/xác nhận. Sự kiện server như tạo đơn/tiền mặt không được sửa giờ phát sinh để làm khớp.
- Giao dịch thực sự ngoài ca có thể được xác nhận như vậy, không phải tạo ca lùi để dọn hàng đợi. Vẫn lưu ở danh sách đã xác nhận ngoài ca, không biến thành tiền của ca nào.
- Sự kiện tạo đơn và dòng nhận tiền là hai loại khác nhau. Hàng đợi đếm sự kiện, không cộng tất cả các dòng thành doanh thu.
- API hỗ trợ phân bổ lại có phiên bản; UI hiện ưu tiên hàng đợi ngoài ca và xem lịch sử. Những điều chỉnh phức tạp trên các giao dịch đã gán cần được kiểm chứng/quản lý cùng quy trình báo cáo sau.

## API

Prefix `/api/v1/pos-shifts`, tất cả xác thực và theo cơ sở.

| API | Công dụng |
| --- | --- |
| GET `/counters` | Quầy hoạt động |
| POST `/counters` | OM/Admin/Quản lý tạo quầy |
| GET `/mine/open` | Các ca của chính người dùng đang mở |
| GET `/staff` | Nhân sự để quản lý mở ca thay |
| GET `/` | Ca của tôi; `view=all` chỉ mở rộng với quyền quản lý/kế toán; lọc ngày nghiệp vụ/trạng thái, 50 bản/trang |
| POST `/` | Mở ca với `operationKey`, `openingCash`, quầy/nhân viên nếu phù hợp quyền |
| GET `/:id` | Tổng hợp hiện tại và bản kết ca gốc |
| POST `/:id/close` | Kết ca một lần, khóa thao tác và ghi chú |
| GET `/outside` | Hàng đợi; `status=confirmed` xem ngoài ca đã xác minh |
| GET `/events/:id/candidates` | Ca phù hợp với quầy/giờ; giờ xác minh có offset nếu cần |
| POST `/events/:id/allocate` | `kind=assign` hoặc `confirm_outside`, `expectedVersion`, khóa thao tác, lý do, chứng từ |
| GET `/events/:id/history` | 100 thao tác xác minh gần nhất |
| GET `/orders/:id/events` | Theo quyền đọc đơn, xem riêng ca tạo đơn và các ca nhận tiền |

Đơn POS mới có `shiftId` hoặc khai báo `outsideReason`/`counterId`; không chấp nhận ca của người khác hoặc ca đã đóng. Client cũ thiếu trường vẫn ghi ngoài ca có nhãn nguồn thiếu lựa chọn, không tự đoán.

## Kiểm chứng và phần tiếp theo

Chạy trên replica set tạm, không dùng dữ liệu thật:

```powershell
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --detectOpenHandles --forceExit --runTestsByPath tests/operationalShifts.test.js tests/inventoryLedger.test.js tests/inventoryPaymentReview.test.js tests/posPaymentService.test.js tests/posReconciliationVersions.test.js tests/posOrdersByDay.test.js tests/operationalImprovements.test.js
```

Đã có tình huống ca qua ngày, ca chồng giờ, nhận QR sau ca, giờ chưa rõ, nguồn cũ, CAS phân bổ, giao dịch thật sự ngoài ca, giữ snapshot, chuyển giao dịch ra khỏi ca đã đóng, tranh chấp kết ca/bán hàng, quyền nhân viên và quyền tự nhận khoản ngân hàng.

Kiểm chứng ngày 02/12/2026: 7 bộ kiểm thử, 89 ca đạt; lint các component thay đổi và build frontend đạt. Trình duyệt dùng API giả lập đã kiểm tra mở/kết ca, xác minh ngoài ca, mở nhanh trong giỏ hàng và gửi đúng ca khi thanh toán; kiểm tra sáng/tối, 375px và desktop. Không dùng dữ liệu vận hành thật.

Probe bố cục được đối chiếu bằng ảnh: tiêu đề trang phía sau modal và tên/trạng thái ca xuống dòng trên mobile là bố cục có chủ ý; nút kết ca giữ độ rộng theo nội dung, không phải nút toàn hàng. Các cảnh báo sidebar, breadcrumb, tìm kiếm toàn hệ thống và scrollbar là thành phần chung bên ngoài thay đổi này. Không thấy tràn ngang hoặc mất nội dung trong phần ca vận hành; nội dung dài cuộn trong modal.

Helper transaction có retry hữu hạn kèm backoff ngắn để không đốt hết số lượt khi một giao dịch khác đang giữ khóa. Không lặp mù callback sau kết quả commit chưa rõ; tiếp tục dùng khóa nghiệp vụ để phát hiện xử lý lại.

Đã nối báo cáo cuối ca Lễ tân (Tiền/Hàng hóa/Hồ sơ), Sale (Doanh thu/Hợp đồng) và PT (Buổi tập/Doanh thu); mỗi phần duyệt riêng, xem `SHIFT_REPORTS.md`. Bảng công và lương thuộc các bước sau. Bảng bán hàng cũ vẫn nhóm theo ngày tạo đơn; ca tiền nhận là dữ liệu riêng. Không tự chuyển sổ kho sang chính thức, không tạo ca hoặc gán lịch sử cho dữ liệu cũ khi triển khai mã.
