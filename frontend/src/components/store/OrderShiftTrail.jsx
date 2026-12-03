import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { posMoney } from '../../utils/posOrderPresentation';
const labels = { order_created: 'Ca tạo đơn', cash_received: 'Ca nhận tiền mặt', bank_received: 'Ca nhận chuyển khoản', bank_refund: 'Ca ghi nhận hoàn ngân hàng', manual_confirmation: 'Xác nhận thủ công' };
export default function OrderShiftTrail({ orderId }) {
  const { user } = useAuth();
  const query = useQuery({ queryKey: ['operationalShifts', user?._id || user?.id, user?.activeBranch, 'order', orderId], queryFn: async () => (await api.get(`/pos-shifts/orders/${orderId}/events`)).data });
  return <section className="pos-shift-trail" aria-label="Ca tạo đơn và ca nhận tiền"><h3>Ca tạo đơn và ca nhận tiền</h3>{query.isLoading ? <p role="status">Đang tải thông tin ca…</p> : query.isError ? <p role="alert">Không tải được thông tin ca. <button type="button" onClick={() => query.refetch()}>Thử lại</button></p> : query.data?.events?.length ? query.data.events.map(event => <div key={event._id}><strong>{labels[event.type] || 'Giao dịch ca'}</strong><p>{event.allocation?.shiftId ? `${event.allocation.shiftId.staffName} · ${event.allocation.shiftId.counterName} · ngày nghiệp vụ ${event.allocation.shiftId.businessDate.split('-').reverse().join('/')}` : event.allocation?.status === 'outside_confirmed' ? 'Đã xác minh là giao dịch ngoài ca' : 'Ngoài ca · chờ OM xác minh'}</p><p>{new Date(event.allocation?.effectiveOccurredAt || event.occurredAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · {posMoney(event.amount)} đ{event.timeBasis === 'unverified' && !event.allocation?.version ? ' · giờ hệ thống tiếp nhận, chưa xác minh giờ ngân hàng' : ''}</p></div>) : <p>Đơn chưa có lịch sử ca vận hành. Dữ liệu cũ được giữ nguyên, không tự gán ngược ca.</p>}</section>;
}
