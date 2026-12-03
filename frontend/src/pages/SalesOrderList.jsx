import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRight, X } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../services/api';
import { posService } from '../services/productService';
import { useAuth } from '../context/AuthContext';
import PointOfSale from './PointOfSale';
import BaseModal from '../components/common/BaseModal';
import PosDayCashReconciliation from '../components/store/PosDayCashReconciliation';
import OperationalShiftPanel from '../components/store/OperationalShiftPanel';
import OrderShiftTrail from '../components/store/OrderShiftTrail';
import { posDate, posDayLabel, posTime, posMoney, posOrderCode, posQuantity, posStaffRole, posInitials, posProductCode, posProductName, posUnit } from '../utils/posOrderPresentation';
import '../components/store/posOrders.css';

const presets = { thisMonth: 'Tháng này', today: 'Hôm nay', yesterday: 'Hôm qua', thisWeek: 'Tuần này', custom: 'Khoảng ngày', all: 'Tất cả' };
const monthLabel = () => { const day = posDate(new Date()); return `Tháng ${Number(day.slice(5, 7))}/${day.slice(0, 4)}`; };

function OrderRow({ order, selected, onOpen }) {
  const name = order.staff?.fullName || order.staff?.username || 'Không xác định';
  const role = posStaffRole(order.staff?.role);
  return <button type="button" className={`pos-order-grid pos-order-row${selected ? ' selected' : ''}`} aria-haspopup="dialog" aria-label={`Xem đơn ${posOrderCode(order)}, ${posTime(order.createdAt)}`} onClick={() => onOpen(order._id)}>
    <span className="pos-weight-600">{posTime(order.createdAt)}</span><span className="pos-weight-600">#{posOrderCode(order)}</span><span className="pos-order-staff"><span className="pos-order-avatar">{posInitials(name)}</span><span className="pos-order-staff-name" title={`${name} · ${role}`}>{name}{role ? ` · ${role}` : ''}</span></span>
    <span><span className={`pos-badge ${order.paymentMethod === 'Tiền mặt' ? 'cash' : 'bank'}`}>{order.paymentMethod === 'Tiền mặt' ? 'Tiền mặt' : 'Chuyển khoản'}</span>{order.status !== 'Đã thanh toán' && <span className={`pos-order-state${order.status === 'Đã huỷ' ? ' cancelled' : ''}`}>{order.status}</span>}</span>
    <span className="pos-order-right">{posQuantity(order)}</span><span className="pos-order-right pos-weight-600">{posMoney(order.totalAmount)} đ</span><span className="pos-order-chevron"><ChevronRight size={16} /></span>
  </button>;
}

function OrderDetails({ orders, selectedId, totalOrders, onSelect, onClose }) {
  const panel = useRef(null);
  const index = orders.findIndex(order => order._id === selectedId);
  const order = orders[index];
  useEffect(() => {
    const previous = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panel.current?.querySelector('button')?.focus();
    const keydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); onClose(); }
      if (event.key !== 'Tab') return;
      const buttons = [...panel.current.querySelectorAll('button:not(:disabled), [href], input, [tabindex="0"]')];
      const first = buttons[0], last = buttons.at(-1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
    };
    document.addEventListener('keydown', keydown);
    return () => { document.body.style.overflow = overflow; document.removeEventListener('keydown', keydown); if (previous?.isConnected) previous.focus(); };
  }, [onClose]);
  if (!order) return null;
  return <div className="pos-detail-backdrop" onClick={onClose}><aside ref={panel} className="pos-detail-panel" role="dialog" aria-modal="true" aria-labelledby="pos-detail-title" onClick={event => event.stopPropagation()}>
    <header className="pos-detail-header"><div><div className="pos-muted">Chi tiết đơn hàng</div><h2 id="pos-detail-title">#{posOrderCode(order)}</h2><p>{posDayLabel(posDate(order.createdAt))} · {posTime(order.createdAt)}</p></div><button type="button" className="pos-detail-close" aria-label="Đóng chi tiết đơn hàng" onClick={onClose}><X size={20} /></button></header>
    <div className="pos-detail-body"><dl className="pos-detail-meta"><div><dt>Nhân viên</dt><dd>{order.staff?.fullName || order.staff?.username || 'Không xác định'}</dd></div><div><dt>Thanh toán</dt><dd>{order.paymentMethod}</dd></div><div><dt>Trạng thái</dt><dd>{order.status}</dd></div><div><dt>Ghi nhận tiền</dt><dd>{({ unpaid: 'Chưa ghi nhận đủ', received: 'Đã ghi nhận', review: 'Cần đối chiếu khoản thu' })[order.paymentState] || (order.status === 'Đã thanh toán' ? 'Đã ghi nhận theo đơn' : 'Chưa ghi nhận đủ')}</dd></div><div><dt>Hàng hóa</dt><dd>{({ pending: 'Chờ xử lý', reserved: 'Đang giữ hàng', sold: 'Đã ghi nhận xuất bán', released: 'Đã nhả hàng', review: 'Cần kiểm tra cấp hàng' })[order.fulfillmentState] || (order.status === 'Đã thanh toán' ? 'Đã ghi nhận xuất bán' : 'Chờ xử lý')}</dd></div><div><dt>Đối chiếu</dt><dd>{order.exceptionState === 'open' ? 'Có ngoại lệ cần xử lý' : order.exceptionState === 'resolved' ? 'Đã xử lý ngoại lệ' : 'Chưa ghi nhận ngoại lệ'}</dd></div><div><dt>Số lượng sản phẩm</dt><dd>{posQuantity(order)}</dd></div></dl>
    <OrderShiftTrail orderId={order._id} />
    <div className="pos-detail-table-scroll"><table className="pos-detail-table"><thead><tr>{['Mã hàng', 'Tên hàng', 'SL', 'Đơn vị', 'Đơn giá', 'Thành tiền'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{(order.details || []).map((item, itemIndex) => <tr key={item._id || itemIndex}><td>{posProductCode(item)}</td><td>{posProductName(item)}</td><td>{item.quantity}</td><td>{posUnit(item)}</td><td>{posMoney(item.sellPrice)}</td><td>{posMoney(item.quantity * item.sellPrice)}</td></tr>)}</tbody></table></div>
    <p className="pos-detail-scroll-hint">Vuốt ngang bảng để xem đủ đơn giá và thành tiền.</p><div className="pos-detail-total"><span>Tổng tiền</span><strong>{posMoney(order.totalAmount)} đ</strong></div></div>
    <footer className="pos-detail-footer"><span className="pos-muted">Đơn {index + 1}/{orders.length} trong ngày{totalOrders > orders.length ? ' đã tải' : ''}</span><nav aria-label="Chuyển đơn hàng"><button type="button" className="pos-order-button" disabled={index <= 0} onClick={() => onSelect(orders[index - 1]._id)}>Đơn trước</button><button type="button" className="pos-order-button" disabled={index >= orders.length - 1} onClick={() => onSelect(orders[index + 1]._id)}>Đơn sau</button></nav></footer>
  </aside></div>;
}

function DayGroup({ group, filters, defaultExpanded }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [more, setMore] = useState([]);
  const [page, setPage] = useState(1);
  const [loadingMore, setLoadingMore] = useState(false);
  const [selectedId, setSelectedId] = useState(null);
  const closeDetails = useCallback(() => setSelectedId(null), []);
  const baseIds = new Set(group.orders.map(order => order._id));
  const orders = [...group.orders, ...more.filter(order => !baseIds.has(order._id))];
  const loadMore = async () => {
    setLoadingMore(true);
    try {
      const result = await posService.getSales({ ...filters, preset: 'custom', startDate: group.date, endDate: group.date, page: page + 1, limit: 100 });
      setMore(previous => [...previous, ...result.sales]); setPage(value => value + 1);
    } catch (err) { toast.error(err.response?.data?.message || 'Không thể tải thêm đơn.'); }
    finally { setLoadingMore(false); }
  };
  return <section className="pos-day-card" aria-label={`Bán hàng ngày ${posDayLabel(group.date)}`}>
    <button type="button" className="pos-day-heading" aria-expanded={expanded} onClick={() => setExpanded(value => !value)}><span className="pos-day-date">{!expanded && <span className="pos-day-caret">▸</span>}{posDayLabel(group.date)}<span className="pos-day-count">{group.totalOrders} đơn{expanded ? ` · ${group.totalItems} sản phẩm` : ''}</span></span><span className="pos-day-totals">{expanded && <><span>Tiền mặt <b>{posMoney(group.cashPaid)} đ</b></span><span>Chuyển khoản <b>{posMoney(group.bankPaid)} đ</b></span></>}<span>Tổng: <b className="pos-day-total-amount">{posMoney(group.totalPaid)} đ</b></span></span></button>
    {expanded && <>
      <PosDayCashReconciliation date={group.date} staffId={filters.staffId} />
      <div className="pos-day-scroll"><div className="pos-day-orders"><div className="pos-order-grid header">{['GIỜ BÁN', 'MÃ ĐƠN', 'NHÂN VIÊN', 'THANH TOÁN', 'SỐ LƯỢNG', 'TỔNG TIỀN', ''].map((label, index) => <div key={index} className={index === 4 || index === 5 ? 'pos-order-right' : ''}>{label}</div>)}</div>{orders.map(order => <OrderRow key={order._id} order={order} selected={selectedId === order._id} onOpen={setSelectedId} />)}</div></div>
      {group.totalOrders > orders.length && <div className="pos-order-more"><span>{orders.length}/{group.totalOrders} đơn</span><button type="button" className="pos-line-action" disabled={loadingMore} onClick={loadMore}>{loadingMore ? 'Đang tải…' : 'Xem thêm đơn'}</button></div>}
    </>}
    {selectedId && <OrderDetails orders={orders} selectedId={selectedId} totalOrders={group.totalOrders} onSelect={setSelectedId} onClose={closeDetails} />}
  </section>;
}

export default function SalesOrderList() {
  const { user, hasPermission } = useAuth();
  const client = useQueryClient();
  const canReadAll = hasPermission('pos.read_all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState({ preset: 'thisMonth', staffId: '', paymentMethod: 'all', startDate: '', endDate: '' });
  const [page, setPage] = useState(1);
  const [dateOpen, setDateOpen] = useState(false);
  const [customDates, setCustomDates] = useState({ start: '', end: '' });
  const [showPos, setShowPos] = useState(false);
  const [exporting, setExporting] = useState(false);
  const datePopup = useRef(null);
  useEffect(() => { const timer = setTimeout(() => { setSearch(searchInput); setPage(1); }, 300); return () => clearTimeout(timer); }, [searchInput]);
  useEffect(() => {
    if (!dateOpen) return;
    const close = event => { if (!datePopup.current?.contains(event.target)) setDateOpen(false); };
    const escape = event => { if (event.key === 'Escape') setDateOpen(false); };
    document.addEventListener('pointerdown', close); document.addEventListener('keydown', escape);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', escape); };
  }, [dateOpen]);
  const params = { ...filters, search };
  const query = useQuery({ queryKey: ['posOrdersByDay', user?._id || user?.id, user?.activeBranch, params, page], queryFn: async () => {
    const result = await posService.getSales({ ...params, groupBy: 'day', limit: 10, page });
    if (!result.success || !Array.isArray(result.groups)) throw new Error('Dữ liệu bán hàng không hợp lệ.');
    return result;
  }, refetchInterval: 30000, refetchIntervalInBackground: false });
  const sellers = useQuery({ queryKey: ['posSellers', user?._id || user?.id, user?.activeBranch], enabled: canReadAll, queryFn: async () => (await api.get('/pos/sellers')).data.sellers });
  const change = (key, value) => { setFilters(previous => ({ ...previous, [key]: value })); setPage(1); };
  const refresh = async () => { await client.invalidateQueries({ queryKey: ['posOrdersByDay'] }); await client.invalidateQueries({ queryKey: ['posDayReconciliation'] }); window.dispatchEvent(new Event('app-data-changed')); };
  const summary = query.data?.summary;
  const groups = query.data?.groups || [];
  const periodLabel = filters.preset === 'thisMonth' ? monthLabel() : filters.preset === 'custom' ? `${posDayLabel(filters.startDate)} – ${posDayLabel(filters.endDate)}` : presets[filters.preset];
  const exportExcel = async () => {
    setExporting(true);
    try {
      const XLSX = await import('../utils/xlsxWriter');
      const rows = []; let totalPages = 1;
      for (let current = 1; current <= totalPages; current++) {
        const result = await posService.getSales({ ...params, page: current, limit: 100 });
        totalPages = result.pagination.totalPages;
        for (const order of result.sales) for (const item of order.details) rows.push({ 'Ngày bán': posDayLabel(posDate(order.createdAt)), 'Giờ bán': posTime(order.createdAt), 'Mã đơn': posOrderCode(order), 'Nhân viên': order.staff?.fullName || order.staff?.username || 'Không xác định', 'Vai trò': posStaffRole(order.staff?.role), 'Thanh toán': order.paymentMethod, 'Trạng thái': order.status, 'Mã hàng': posProductCode(item), 'Tên hàng': posProductName(item), 'Số lượng': item.quantity, 'Đơn vị': posUnit(item), 'Đơn giá': item.sellPrice, 'Thành tiền': item.quantity * item.sellPrice });
      }
      if (!rows.length) { toast.error('Không có đơn hàng để xuất.'); return; }
      const workbook = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Chi tiết đơn hàng'); await XLSX.writeFile(workbook, `Ban_hang_theo_don_${posDate(new Date())}.xlsx`);
      toast.success('Đã xuất Excel chi tiết đơn hàng');
    } catch (err) { toast.error(err.response?.data?.message || 'Không thể xuất Excel.'); }
    finally { setExporting(false); }
  };
  return <div className="pos-orders-page">
    <header className="pos-orders-heading"><div className="pos-orders-heading-meta">CỬA HÀNG VÀ KHO</div><div className="pos-heading-title-row"><h1>Bán hàng tại quầy</h1><OperationalShiftPanel /></div><p>Theo dõi doanh thu POS, rà soát từng đơn theo ngày và đối soát doanh thu cuối ca.</p></header>
    <section className="pos-orders-filters" aria-label="Bộ lọc bán hàng">
      <input className="pos-order-search" type="search" aria-label="Tìm mã đơn hoặc tên sản phẩm" placeholder="Tìm mã đơn hoặc tên sản phẩm" value={searchInput} onChange={event => setSearchInput(event.target.value)} />
      <select className="pos-order-select" aria-label="Nhân viên" value={canReadAll ? filters.staffId : 'self'} disabled={!canReadAll} onChange={event => change('staffId', event.target.value)}>{canReadAll ? <><option value="">Nhân viên: Tất cả</option>{(sellers.data || []).filter(seller => ['om', 'reception', 'recep'].includes(seller.role)).map(seller => <option key={seller._id} value={seller._id}>Nhân viên: {seller.fullName || seller.username}</option>)}</> : <option value="self">Nhân viên: {user?.fullName || user?.username}</option>}</select>
      <select className="pos-order-select" aria-label="Thanh toán" value={filters.paymentMethod} onChange={event => change('paymentMethod', event.target.value)}><option value="all">Thanh toán: Tất cả</option><option value="Tiền mặt">Tiền mặt</option><option value="Chuyển khoản QR">Chuyển khoản</option></select>
      <div className="pos-order-date-wrap" ref={datePopup}><button type="button" className="pos-order-period" aria-expanded={dateOpen} onClick={() => setDateOpen(value => !value)}>Thời gian</button>{dateOpen && <div className="pos-order-date-popup"><div className="pos-order-date-presets">{Object.entries(presets).filter(([key]) => key !== 'custom').map(([key, label]) => <button key={key} type="button" className={filters.preset === key ? 'active' : ''} onClick={() => { change('preset', key); setDateOpen(false); }}>{label}</button>)}</div><div className="pos-order-custom-dates"><label>Từ ngày<input type="date" aria-label="Từ ngày" value={customDates.start} onChange={event => setCustomDates({ ...customDates, start: event.target.value })} /></label><label>Đến ngày<input type="date" aria-label="Đến ngày" value={customDates.end} onChange={event => setCustomDates({ ...customDates, end: event.target.value })} /></label></div><button type="button" className="pos-order-button" disabled={!customDates.start || !customDates.end || customDates.start > customDates.end} onClick={() => { setFilters(previous => ({ ...previous, preset: 'custom', startDate: customDates.start, endDate: customDates.end })); setPage(1); setDateOpen(false); }}>Áp dụng</button></div>}</div>
      <button type="button" className="pos-order-button" disabled={exporting || query.isLoading || query.isError} onClick={exportExcel}>{exporting ? 'Đang xuất…' : 'Xuất Excel'}</button><button type="button" className="pos-order-primary" onClick={() => setShowPos(true)}>+ Đơn hàng mới</button>
    </section>
    <section className="pos-order-report" aria-label="Danh sách đơn hàng theo ngày">
      <div className="pos-order-summary"><div className="pos-order-summary-label">{periodLabel}</div><div className="pos-order-summary-totals"><div><span>Tổng doanh thu</span><strong>{query.isLoading ? '…' : query.isError ? '—' : `${posMoney(summary?.totalAmount)} đ`}</strong></div><div><span>Đã thanh toán</span><strong>{query.isLoading ? '…' : query.isError ? '—' : `${posMoney(summary?.totalPaid)} đ`}</strong></div></div></div>
      {query.isLoading ? <div className="pos-order-empty" role="status">Đang tải đơn hàng…</div> : query.isError ? <div className="pos-order-error" role="alert">Không thể tải dữ liệu bán hàng.<button type="button" className="pos-order-button" onClick={() => query.refetch()}>Thử lại</button></div> : groups.length ? groups.map((group, index) => <DayGroup key={`${group.date}-${JSON.stringify(params)}`} group={group} filters={params} defaultExpanded={index === 0} />) : <div className="pos-order-empty">Chưa có đơn hàng trong thời gian này.</div>}
      {(query.data?.pagination?.totalPages || 1) > 1 && <div className="pos-order-pagination"><span>Trang {page}/{query.data.pagination.totalPages}</span><nav aria-label="Phân trang ngày bán hàng"><button type="button" className="pos-order-button" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Trang trước</button><button type="button" className="pos-order-button" disabled={page >= query.data.pagination.totalPages} onClick={() => setPage(value => value + 1)}>Trang sau</button></nav></div>}
    </section>
    {showPos && <BaseModal title="Đơn hàng mới" maxWidth="max-w-6xl" onClose={() => { setShowPos(false); refresh(); }}><PointOfSale onClose={() => { setShowPos(false); refresh(); }} onFinish={refresh} /></BaseModal>}

  </div>;
}
