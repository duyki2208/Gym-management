# Sổ kho 1a — triển khai và kiểm chứng

## Bản triển khai hiện tại

- Trong **Cửa hàng → Sản phẩm và tồn kho → Mở sổ kho**, có số dư vật lý/giữ/khả dụng, lịch sử, ngoại lệ và điều chỉnh có lý do.
- Chưa khai mở: không tự tạo số dư, không chuyển nguồn tồn, không tự chạy hết hạn đơn cũ.
- Chỉ Admin được khai mở bằng số đếm thực tế và cấu hình thời gian tường minh. Phải xác minh tất cả đơn QR chờ; đơn hàng đã giao nhưng chưa thanh toán phải được xử lý riêng trước khai mở, không xác nhận đó là hàng còn trong kho.
- Khai mở chỉ cho vào `shadow`. Các giao dịch nhập/POS/QR/hủy ghi nguồn bền vững cùng transaction; worker xử lý sổ đối chiếu mà không trừ tồn vận hành lần nữa.
- Worker mỗi 5 phút xử lý tối đa 500 nguồn/cơ sở rồi so sánh khi hết backlog. Lỗi phát lại dừng tại nguồn lỗi và tạo ngoại lệ; không bỏ qua để tạo kết quả khớp giả.
- Nhập kho nguyên tử, có người thực hiện và hỗ trợ `Idempotency-Key`; giao diện giữ khóa khi gửi lại cùng một phiếu.
- Điều chỉnh shadow cập nhật tồn vận hành và sổ trong cùng transaction, yêu cầu hết backlog và không ảnh hưởng hàng giữ. Từ khi khai mở, API sản phẩm chặn thay đổi số tồn trực tiếp; sửa thông tin không đổi tồn vẫn được phép.
- Xóa sản phẩm chuyển thành ngừng kinh doanh, giữ nguyên hồ sơ và phiếu giữ. Không tự xóa/nhả các đơn đang xử lý.
- Dòng sổ/thao tác/kết quả đối chiếu/lịch sử chế độ là append-only qua model và API. Vẫn cần cấu hình quyền DB, sao lưu và kiểm tra vận hành để chống sửa ngoài ứng dụng.
- Sự kiện nhà cung cấp của đơn đã xác định có bản ghi quan sát và kết quả xử lý khi kho đã khai mở hoặc theo dõi ca POS đã được kích hoạt bằng lần mở ca/tạo đơn mới đầu tiên. Tiền thiếu, tiền đến sau hủy hoặc cần xem xét không bị mất dấu khi hoàn tất đơn bị từ chối. Bản quan sát không tự cộng thêm một khoản doanh thu.
- Khóa sự kiện gồm nhà cung cấp/tài khoản nhận/mã giao dịch; nội dung khác cùng khóa thành ngoại lệ. Không lưu token hoặc secret webhook trong payload quan sát.
- Dịch vụ kho có cập nhật số dư có điều kiện, chuyển vị trí, chống ghi lặp, đảo dòng một lần, rollback nhiều sản phẩm và retry có giới hạn.
- Có đường xử lý hết hạn và cấp lại hàng cho thanh toán muộn trong dịch vụ ở chế độ chính thức. Shadow **không** tự hủy đơn cũ theo thời hạn mới. Các tình huống chính thức chỉ được chạy bằng fixture trong DB kiểm thử, không dùng DB thật.
- Khóa writer theo cơ sở ngăn giao dịch legacy đang chạy đi qua ranh giới khai mở. Snapshot tồn lúc bắt đầu kiểm kê được kiểm tra lại; nếu thay đổi phải kiểm kê/tải lại.

## Chưa tự động chuyển chính thức

Không có nút hay endpoint chuyển `authoritative` trong bản này. Đây là chặn phát hành có chủ đích, không phải cho phép đổi mode trực tiếp trong DB.

Trước khi phát hành chuyển chính thức cần:

1. Có bằng chứng shadow trong vận hành thật, các nghiệp vụ đủ lượt thử và không còn lệch chưa giải thích.
2. Chốt khoảng thời gian theo dõi và thẩm quyền xác nhận; thống nhất runtime và phiên bản MongoDB mục tiêu.
3. Kiểm chứng adapter quay lui, tiếp nhận webhook khi dừng ghi và thử failover/commit chưa xác định trên staging tương đương production.
4. Hoàn thiện luồng tài chính cho hoàn tiền/bù/chờ/đổi hàng có chứng từ. Hiện nút ghi kết quả ngoại lệ là **ghi xác nhận kết quả đã xử lý**, không tự hoàn tiền hay thu bồi hoàn.
5. Nghiệm thu công cụ khoản thu/ghép xác nhận thủ công bằng sao kê thực tế, mở rộng tiếp nhận đầy đủ giao dịch ngân hàng và khoản chưa tìm được đơn. Webhook không xác định được đơn vẫn đi theo luồng cũ, chưa phải sổ nhận toàn bộ giao dịch ngân hàng.
6. Kiểm chứng đầy đủ trạng thái thanh toán/cấp hàng/ngoại lệ và cách đọc chúng ở báo cáo. Báo cáo hiện tại chưa được đổi sang sổ khoản thực nhận mới.

Không sử dụng việc test code của nhánh chính thức đã đạt để bỏ qua các điều kiện vận hành này. Giới hạn nhiều vị trí, cấu hình giữ/ghi lùi và quy trình xử lý cần được OM dùng thử.

## Các API (đều theo cơ sở đã xác thực)

Prefix: `/api/v1/inventory-ledger`.

| API | Quyền | Công dụng |
| --- | --- | --- |
| GET `/status` | `inventory.read` | Chế độ, backlog, ngoại lệ và kết quả so sánh gần nhất |
| GET `/opening-preview` | Admin + quyền đọc | Sản phẩm và đơn chờ để kiểm kê; không tự lấy tồn làm số đếm |
| POST `/opening` | Admin + quyền đọc | Khai mở shadow một lần; toàn bộ kiểm kê và các đơn chờ đã xác minh |
| POST `/pause` | Admin + quyền đọc | `{ paused, reason }`; tăng epoch và ghi lịch sử, không đổi mode |
| GET/POST `/locations` | Đọc / `product.manage` | Danh sách hoặc tạo vị trí |
| GET `/balances` | Đọc | Số dư theo vị trí; hiện trả tối đa 5.000 dòng |
| GET `/entries` | Đọc | Lọc sản phẩm/vị trí, 100 dòng mỗi trang |
| POST `/adjustments` | `product.manage` | Mã thao tác, sản phẩm, vị trí, lượng thay đổi, lý do, kỳ cũ liên quan |
| POST `/transfers` | `product.manage` | Chuyển hàng chưa giữ giữa hai vị trí; tất cả hoặc không dòng nào |
| POST `/replay` | `product.manage` | Phát lại tối đa 100 nguồn đang chờ |
| POST `/compare` | `product.manage` | Snapshot so sánh cùng transaction; có backlog thì kết quả chưa đủ để kết luận lệch |
| GET `/exceptions` | Đọc | Tối đa 500 ngoại lệ mở; `status=resolved` để xem đã xử lý |
| POST `/exceptions/:id/resolve` | `product.manage` | Lưu kết quả/giải trình/người xác nhận; không tự thực hiện nghiệp vụ tài chính |

Không có API sửa/xóa dòng sổ. API thao tác có kiểm tra quyền ở server; việc chỉ ẩn nút không được coi là phân quyền.

## Cách chạy kiểm thử

Trong `backend`:

```powershell
node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --detectOpenHandles --forceExit --runTestsByPath tests/posReconciliationVersions.test.js tests/inventoryPaymentReview.test.js tests/inventoryLedger.test.js tests/posPaymentService.test.js tests/posOrdersByDay.test.js tests/operationalImprovements.test.js
```

`inventoryLedger.test.js` chủ động bật replica set tạm. Không nạp URI thật để kiểm thử này ghi lên dữ liệu vận hành. Các kiểm thử bao gồm tranh chấp phần hàng cuối, rollback nhiều dòng, QR, webhook lặp/xung đột, hết hạn tranh chấp thanh toán, tiền đến muộn thiếu hàng, khai mở, điều chỉnh, đảo dòng, chuyển vị trí và quyền API.

Giao diện đã thử khai mở/điều chỉnh bằng API giả lập ở desktop và mobile, sáng/tối. Kiểm thử giao diện không phải bằng chứng đã kiểm kê hay kích hoạt kho thật.

## Các phần tiếp theo của lộ trình

- Phiên bản hóa đối soát ngày đã triển khai: chốt lần đầu tạo bản 1, bổ sung cần lý do và phiên bản đang đọc, bản cũ được giữ riêng; vẫn cần nghiệp vụ duyệt từng phần khi xây báo cáo kết ca.
- Nền tảng 1b đã triển khai: ca vận hành, ngày nghiệp vụ, ca chồng giờ, liên kết ca tạo đơn/ca nhận tiền và hàng đợi Ngoài ca. Xem `OPERATIONAL_SHIFTS.md` để biết quy tắc gán ca và giới hạn hiện tại.
- Đã nối báo cáo cuối ca Lễ tân từng phần Tiền/Hàng hóa/Hồ sơ và duyệt OM/Admin; xem `SHIFT_REPORTS.md`. Tiếp theo mở rộng Sale/PT; chấm công, KPI, phiếu lương giữ đúng thứ tự đã thống nhất.

Không thay đổi cấu hình hoặc số dư DB thật chỉ bằng việc triển khai mã nguồn này. Sau khi cập nhật backend/frontend, người có quyền mới nhập kiểm kê và xác nhận khai mở trên giao diện.

## Bổ sung: lịch sử đối soát và khoản thu

- Dải đối soát trong Bán hàng có nút Lịch sử. Lưu lần đầu tạo bản 1; mỗi bổ sung tạo bản mới với lý do, liên kết bản trước và danh sách đơn làm căn cứ. Hai người sửa cùng phiên bản chỉ một người được lưu.
- `GET /api/v1/pos/day-reconciliation/history?date=YYYY-MM-DD&staffId=...&page=1` dùng cùng quyền xem phạm vi nhân viên như đối soát hiện tại. Bản cũ chưa có lịch sử được ghi rõ là bản cũ, không dựng các lần sửa đã mất.
- `POST /api/v1/pos/day-reconciliation` cần `expectedVersion`; bổ sung bản đã có cần `reason`. Việc lưu mới và đọc lịch sử nhất quán yêu cầu replica set; không fallback ghi thiếu lịch sử trên standalone.
- Trong Sổ kho có tab Khoản thu cho Admin/OM/Kế toán/Quản lý có quyền đọc POS toàn cơ sở. Lưu thao tác còn cần `payment.confirm`; Lễ tân không có quyền giải quyết khoản thu tại tab này dù có quyền xác nhận POS thông thường.
- `GET /api/v1/inventory-ledger/payments`: lọc `preset`, `status`, `page`; 50 khoản/trang. Tổng quan gồm ngân hàng đã tiếp nhận, khoản hoàn đã ghi nhận, thu ròng; đây không phải doanh thu đơn và không cộng vào doanh thu lần nữa.
- Tổng quan Khoản thu vẫn tính tiền vào theo `receivedAt` của hệ thống và khoản hoàn theo thời điểm hệ thống ghi nhận thao tác. Ca vận hành là góc nhìn riêng: dùng giờ ngân hàng hợp lệ để tìm ca nhận tiền; giờ thiếu, không xác minh được hoặc nhiều ca phù hợp được chuyển vào Ngoài ca để kiểm tra. Hai bộ lọc thời gian không được coi là tương đương.
- Xác nhận QR thủ công sau khai mở được ghi chờ khớp ngân hàng; chưa tự tính là khoản ngân hàng đã tiếp nhận. Khi webhook khớp, ghép vào giao dịch đã có và giải quyết ngoại lệ; không tạo thêm giao dịch thu.
- `GET /api/v1/inventory-ledger/payments/:id/actions` xem lịch sử; `POST` cùng đường dẫn lưu thao tác với `operationKey`, `kind`, `reason`, chứng từ và tham số liên quan.
- `hold`: giữ chờ kiểm tra/bổ sung, không hoàn tất đơn hoặc tăng doanh thu.
- `match_manual`: xác minh khoản ngân hàng đúng bằng giao dịch đã xác nhận của cùng đơn, gắn duy nhất một khoản vào giao dịch đó. Không ghép nếu đã có mã giao dịch ngân hàng khác.
- `refund_recorded`: chỉ ghi khoản hoàn đã thực hiện bên ngoài có mã giao dịch/chứng từ, số tiền và thời điểm có múi giờ. Hiện chỉ ghi đúng toàn bộ phần chưa phân bổ/phần dư, không hỗ trợ hoàn hàng của doanh thu đã hoàn tất hoặc ghi hoàn từng phần. Không gọi ngân hàng và không chuyển tiền.
- `confirm_original`: đối chiếu chứng từ để xác nhận nội dung gốc của sự kiện bị gửi lại khác nội dung. Không sửa số tiền gốc; trường hợp dữ liệu gốc thực sự sai vẫn cần quy trình điều chỉnh có kiểm soát, không xác nhận sai cho khớp.
- Chuyển nhiều lần/thiếu tiền được giữ thành từng bản quan sát; chưa tự cộng gộp để hoàn tất POS. Công cụ giữ chờ và ghi hoàn giúp xử lý có dấu vết mà không tạo doanh thu giả.
- Mã hoàn và khoản hoàn có ràng buộc chống ghi lặp. Khoản đã ghi hoàn không được webhook phát lại hoàn tất đơn lần nữa. Mọi thao tác có người thực hiện, tên tại thời điểm ghi nhận, lý do, chứng từ và kết quả.
- Ngoại lệ thanh toán không thể đóng bằng API giải trình kho thông thường. Xử lý gốc có chứng từ mới giải quyết đúng loại ngoại lệ; xác minh xung đột không tự giải quyết một khoản chuyển thiếu/dư khác.
- Đơn POS có ba trạng thái độc lập: ghi nhận tiền, xuất/giữ hàng và ngoại lệ. Trạng thái bán hàng cũ vẫn giữ để tương thích; sổ tiền và dữ liệu xuất bán không được suy lẫn nhau.
- Bản kê khoản thu và lịch sử đối soát được đọc trong snapshot transaction để không trộn các thời điểm khi có giao dịch đồng thời.

Kiểm chứng đợt bổ sung: 68 kiểm thử backend liên quan đạt trên MongoDB replica set tạm; lint/build frontend đạt. Đã thử sửa có lý do, xem lịch sử và ghi hướng xử lý khoản thu trên browser bằng API giả lập, ở desktop/mobile sáng/tối. Các cảnh báo probe còn ở nền Sản phẩm/Sidebar/toolbar cũ ngoài phần sửa không được coi là đã khắc phục. Không ghi lên dữ liệu thật hoặc chuyển chế độ chính thức trong đợt này.
