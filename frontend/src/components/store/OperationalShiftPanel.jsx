import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';
import { posMoney, posOrderCode } from '../../utils/posOrderPresentation';
import toast from 'react-hot-toast';

const base = '/pos-shifts';
const box = 'rounded-xl border border-border-light p-4 dark:border-border-dark';
const time = value => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Đang làm việc';
const localTime = value => new Date(+new Date(value) + 7 * 3600000).toISOString().slice(0, 19);
const eventNames = { order_created: 'Tạo đơn', cash_received: 'Nhận tiền mặt', bank_received: 'Nhận chuyển khoản', bank_refund: 'Ghi nhận hoàn ngân hàng', manual_confirmation: 'Xác nhận thủ công' };
const reasonNames = { explicit_outside: 'Đã khai báo ngoài ca', missing_shift_selection: 'Nguồn tạo đơn chưa chọn ca', no_matching_shift: 'Không có ca tại thời điểm giao dịch', overlapping_shifts: 'Có nhiều ca cùng phù hợp', unverified_payment_time: 'Chưa xác minh được giờ ngân hàng', counter_unknown: 'Chưa biết quầy phát sinh', no_receipt_authorized_shift: 'Chưa có ca đủ quyền nhận khoản này', confirmed_outside: 'Đã xác nhận là ngoài ca' };

function OpenShift({ counters, staff, user, canManage, onFinish }) {
  const [form, setForm] = useState({ counterId: '', staffId: String(user._id || user.id), openingCash: '', note: '' });
  const [operationKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { const { data } = await api.post(base, { operationKey, ...form, openingCash: Number(form.openingCash), counterId: form.counterId || undefined }); await onFinish(data.shift); toast.success('Đã mở ca vận hành'); }
    catch (err) { setError(err.response?.data?.message || 'Không thể mở ca.'); }
    finally { setBusy(false); }
  }}>
    <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Ca bắt đầu theo giờ hệ thống. Ngày nghiệp vụ lấy theo ngày bắt đầu, kể cả khi kết ca sau nửa đêm. Tiền đầu ca là tiền quỹ, không phải doanh thu.</p>
    {canManage && <FormField id="shift-staff" label="Nhân viên mở ca" required><select id="shift-staff" className={inputClassName} value={form.staffId} onChange={event => setForm({ ...form, staffId: event.target.value })}><option value={String(user._id || user.id)}>{user.fullName || user.username} · Tôi</option>{staff.filter(member => member._id !== String(user._id || user.id)).map(member => <option key={member._id} value={member._id}>{member.fullName || member.username}</option>)}</select></FormField>}
    <div className="grid gap-4 sm:grid-cols-2"><FormField id="shift-counter" label="Quầy"><select id="shift-counter" className={inputClassName} value={form.counterId} onChange={event => setForm({ ...form, counterId: event.target.value })}><option value="">Quầy chính</option>{counters.filter(counter => counter.code !== 'MAIN').map(counter => <option key={counter._id} value={counter._id}>{counter.name}</option>)}</select></FormField><FormField id="shift-opening-cash" label="Tiền mặt đầu ca (đ)" required><input id="shift-opening-cash" className={inputClassName} required type="number" min="0" step="1" value={form.openingCash} onChange={event => setForm({ ...form, openingCash: event.target.value })} /></FormField></div>
    <FormField id="shift-opening-note" label="Ghi chú đầu ca"><textarea id="shift-opening-note" className={inputClassName} maxLength={2000} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} /></FormField>
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
    <Button type="submit" loading={busy}>Xác nhận mở ca</Button>
  </form>;
}

function ShiftDetail({ shiftId, user, canManage, onChange }) {
  const [note, setNote] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [operationKey] = useState(() => crypto.randomUUID());
  const query = useQuery({ queryKey: ['operationalShifts', user?._id, user?.activeBranch, 'detail', shiftId], queryFn: async () => (await api.get(`${base}/${shiftId}`)).data });
  if (query.isLoading) return <p role="status">Đang tải chi tiết ca…</p>;
  if (query.isError) return <p role="alert">Không tải được ca. <button type="button" className="underline" onClick={() => query.refetch()}>Thử lại</button></p>;
  const { shift, totals, snapshot, pendingOrderIds } = query.data;
  return <section className={`${box} space-y-4`}>
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="text-base font-semibold">{shift.counterName} · {shift.staffName}</h3><span className="text-sm">{shift.status === 'open' ? 'Ca đang mở' : 'Ca đã kết thúc'}</span></div>
    <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Ngày nghiệp vụ {shift.businessDate.split('-').reverse().join('/')} · {time(shift.openedAt)} → {time(shift.closedAt)}</p>
    <p className="text-sm">Tiền quỹ đầu ca: <strong>{posMoney(shift.openingCash)} đ</strong></p>
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{[['Đơn tạo trong ca', `${totals.orders} đơn · ${posMoney(totals.orderValue)} đ`], ['Tiền mặt đã nhận', `${posMoney(totals.cashReceived)} đ`], ['Chuyển khoản đã nhận', `${posMoney(totals.bankReceived)} đ`], ['Hoàn ngân hàng ghi nhận', `${posMoney(totals.bankRefunded)} đ`], ['Xác nhận thủ công trong ca', `${posMoney(totals.manualConfirmed)} đ`], ['Đơn còn chờ thanh toán', `${pendingOrderIds.length} đơn`]].map(([label, value]) => <div key={label} className={box}><p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{label}</p><p className="mt-2 text-sm font-semibold">{value}</p></div>)}</div>
    <p className="text-xs text-text-muted-light dark:text-text-muted-dark">Giá trị đơn tạo, tiền thực nhận và xác nhận thủ công là các thông tin riêng; không cộng chúng thành doanh thu. Kết thúc ca chưa phải duyệt báo cáo hay xác nhận tiền/hàng đã khớp.</p>
    {snapshot && <div className={box}><h4 className="text-sm font-semibold">Bản kết ca ban đầu được giữ nguyên</h4><p className="mt-2 text-sm">{time(snapshot.closedAt)} · {snapshot.actorName || 'Người kết ca'}</p><p className="mt-2 text-sm">Tiền mặt: {posMoney(snapshot.totals.cashReceived)} đ · Chuyển khoản: {posMoney(snapshot.totals.bankReceived)} đ · {snapshot.totals.orders} đơn tạo</p>{snapshot.note && <p className="mt-2 whitespace-pre-wrap text-sm">{snapshot.note}</p>}{totals.lateChanges > 0 && <p role="status" className="mt-3 text-sm text-amber-800 dark:text-amber-200">Có {totals.lateChanges} giao dịch được ghi nhận hoặc phân bổ lại sau kết ca. Các số phía trên là số hiện tại; bản kết ca ban đầu không bị sửa.</p>}</div>}
    {shift.status === 'open' && (canManage || String(shift.staffId) === String(user._id || user.id)) && <form className="space-y-3 border-t border-border-light pt-4 dark:border-border-dark" onSubmit={async event => {
      event.preventDefault(); setBusy(true); setError('');
      try { await api.post(`${base}/${shift._id}/close`, { operationKey, note }); await onChange(); toast.success('Đã kết thúc ca và giữ bản tổng hợp ban đầu'); }
      catch (err) { setError(err.response?.data?.message || 'Không thể kết ca.'); }
      finally { setBusy(false); }
    }}><FormField id="shift-closing-note" label="Ghi chú kết ca" required={String(shift.staffId) !== String(user._id || user.id)}><textarea id="shift-closing-note" className={inputClassName} maxLength={2000} required={String(shift.staffId) !== String(user._id || user.id)} value={note} onChange={event => setNote(event.target.value)} /></FormField><p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Sau khi kết thúc, không thể tạo đơn mới vào ca này. Chuyển khoản đến sau được xét theo ca tại thời điểm nhận, không kéo về ca tạo đơn.</p>{error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}<Button type="submit" loading={busy}>Xác nhận kết thúc ca</Button></form>}
  </section>;
}

function AllocateEvent({ event, user, onFinish, onClose }) {
  const bank = ['bank_received', 'bank_refund'].includes(event.type);
  const [form, setForm] = useState({ kind: 'assign', shiftId: '', verifiedTime: event.timeBasis === 'unverified' ? '' : bank ? localTime(event.occurredAt) : '', reason: '', evidence: '' });
  const [operationKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const candidateTime = form.verifiedTime && bank ? new Date(`${form.verifiedTime}+07:00`) : null;
  const verifiedOccurredAt = candidateTime && Number.isFinite(+candidateTime) ? candidateTime.toISOString() : undefined;
  const candidates = useQuery({ queryKey: ['operationalShifts', user._id, user.activeBranch, 'candidates', event._id, verifiedOccurredAt], queryFn: async () => (await api.get(`${base}/events/${event._id}/candidates`, { params: { verifiedOccurredAt } })).data });
  return <form className={`${box} space-y-4`} onSubmit={async submitEvent => {
    submitEvent.preventDefault(); setBusy(true); setError('');
    try { await api.post(`${base}/events/${event._id}/allocate`, { operationKey, kind: form.kind, shiftId: form.kind === 'assign' ? form.shiftId : undefined, expectedVersion: event.allocation.version, reason: form.reason, evidence: form.evidence, verifiedOccurredAt }); toast.success('Đã lưu xác minh ngoài ca và lịch sử'); await onFinish(); }
    catch (err) { setError(err.response?.data?.message || 'Không thể lưu phân bổ.'); }
    finally { setBusy(false); }
  }}>
    <h4 className="text-sm font-semibold">Xác minh: {eventNames[event.type]} · {posMoney(event.amount)} đ</h4>
    <FormField id="shift-allocation-kind" label="Cách xử lý"><select id="shift-allocation-kind" className={inputClassName} value={form.kind} onChange={change => setForm({ ...form, kind: change.target.value })}><option value="assign">Gắn vào ca phù hợp, có căn cứ</option><option value="confirm_outside">Xác nhận giao dịch thực sự ngoài ca</option></select></FormField>
    {bank && <FormField id="shift-verified-time" label="Giờ ngân hàng đã xác minh (giờ Việt Nam)" required={event.timeBasis === 'unverified'}><input id="shift-verified-time" className={inputClassName} type="datetime-local" step="1" required={event.timeBasis === 'unverified'} value={form.verifiedTime} onChange={change => setForm({ ...form, verifiedTime: change.target.value, shiftId: '' })} /></FormField>}
    {form.kind === 'assign' && <FormField id="shift-allocation-target" label="Ca phù hợp với giờ và quầy" required><select id="shift-allocation-target" className={inputClassName} required value={form.shiftId} onChange={change => setForm({ ...form, shiftId: change.target.value })}><option value="">Chọn ca đã kiểm tra</option>{(candidates.data?.shifts || []).map(shift => <option key={shift._id} value={shift._id}>{shift.staffName} · {shift.counterName} · CA{shift._id.slice(-6).toUpperCase()} · {time(shift.openedAt)} → {time(shift.closedAt)}</option>)}</select>{candidates.isError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Không tải được các ca phù hợp.</p>}{!candidates.isLoading && !candidates.data?.shifts?.length && <p className="mt-2 text-sm text-text-secondary-light dark:text-text-secondary-dark">Chưa có ca phù hợp. Kiểm tra lại giờ ngân hàng hoặc xác nhận đây là giao dịch thực sự ngoài ca; không tạo lùi ca để làm khớp.</p>}</FormField>}
    <FormField id="shift-allocation-reason" label="Lý do xác minh" required><textarea id="shift-allocation-reason" className={inputClassName} required maxLength={2000} value={form.reason} onChange={change => setForm({ ...form, reason: change.target.value })} /></FormField>
    <FormField id="shift-allocation-evidence" label="Chứng từ / căn cứ đối chiếu" required><input id="shift-allocation-evidence" className={inputClassName} required maxLength={2000} value={form.evidence} onChange={change => setForm({ ...form, evidence: change.target.value })} /></FormField>
    {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}<div className="flex gap-2"><Button type="submit" loading={busy}>Lưu xác minh ngoài ca</Button><Button variant="secondary" disabled={busy} onClick={onClose}>Đóng xác minh</Button></div>
  </form>;
}

function AllocationHistory({ eventId, user }) {
  const query = useQuery({ queryKey: ['operationalShifts', user._id, user.activeBranch, 'history', eventId], queryFn: async () => (await api.get(`${base}/events/${eventId}/history`)).data });
  return <section className={`${box} space-y-3`}><h4 className="text-sm font-semibold">Lịch sử xác minh (100 thao tác gần nhất)</h4>{query.isLoading ? <p role="status" className="text-sm">Đang tải lịch sử…</p> : query.isError ? <p role="alert" className="text-sm">Không tải được lịch sử.</p> : query.data?.allocations?.length ? query.data.allocations.map(row => <article key={row._id} className="border-t border-border-light pt-3 text-sm dark:border-border-dark"><p className="font-medium">{row.kind === 'confirm_outside' ? 'Xác nhận giao dịch ngoài ca' : `Gắn vào ca ${row.toShiftId?.staffName || ''} · ${row.toShiftId?.counterName || ''}`}</p><p className="mt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">{time(row.createdAt)} · {row.actorName || 'Quản lý'}</p><p className="mt-2 whitespace-pre-wrap">{row.reason}</p><p className="mt-1">Chứng từ: {row.evidence}</p><p className="mt-1 text-xs">Mốc giờ lưu gốc: {time(row.originalOccurredAt)} · Sau xác minh: {time(row.effectiveOccurredAt)}</p></article>) : <p className="text-sm">Chưa có xác minh thủ công.</p>}</section>;
}

function CounterSetup({ counters, onChange }) {
  const [code, setCode] = useState(''), [name, setName] = useState(''), [busy, setBusy] = useState(false), [error, setError] = useState('');
  return <div className="space-y-4"><p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Quầy dùng để phân biệt nơi phát sinh giao dịch và ca trực. Tạo quầy không tự chuyển hàng hoặc thay đổi các vị trí kho.</p><div className="space-y-2">{counters.map(counter => <p key={counter._id} className={`${box} text-sm`}><strong>{counter.code}</strong> · {counter.name}</p>)}{!counters.length && <p className="text-sm">Quầy chính sẽ được tạo khi mở ca hoặc ghi nhận đơn đầu tiên.</p>}</div><form className={`${box} space-y-3`} onSubmit={async event => { event.preventDefault(); setBusy(true); setError(''); try { await api.post(`${base}/counters`, { code, name }); setCode(''); setName(''); await onChange(); toast.success('Đã tạo quầy vận hành'); } catch (err) { setError(err.response?.data?.message || 'Không thể tạo quầy.'); } finally { setBusy(false); } }}><FormField id="shift-counter-code" label="Mã quầy" required><input id="shift-counter-code" className={inputClassName} required maxLength={30} pattern="[A-Z0-9_\-]+" value={code} onChange={event => setCode(event.target.value.toUpperCase())} /></FormField><FormField id="shift-counter-name" label="Tên quầy" required><input id="shift-counter-name" className={inputClassName} required maxLength={100} value={name} onChange={event => setName(event.target.value)} /></FormField>{error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}<Button type="submit" loading={busy}>Tạo quầy</Button></form></div>;
}

export default function OperationalShiftPanel() {
  const { user } = useAuth(); const client = useQueryClient();
  const [opened, setOpened] = useState(false), [tab, setTab] = useState('mine'), [page, setPage] = useState(1), [date, setDate] = useState(''), [selectedShift, setSelectedShift] = useState(null), [selectedEvent, setSelectedEvent] = useState(null), [outsideStatus, setOutsideStatus] = useState('open');
  const canManage = ['admin', 'om', 'manager'].includes(user?.role), canReadAll = canManage || user?.role === 'accountant';
  const prefix = ['operationalShifts', user?._id || user?.id, user?.activeBranch];
  const query = useQuery({ queryKey: [...prefix, 'list', tab, date, page, outsideStatus], enabled: opened, queryFn: async () => {
    const [counters, result] = await Promise.all([api.get(`${base}/counters`), api.get(tab === 'outside' ? `${base}/outside` : base, { params: tab === 'outside' ? { page, status: outsideStatus } : { page, businessDate: date || undefined, view: tab === 'all' ? 'all' : 'mine' } })]);
    return { counters: counters.data.counters || [], ...result.data };
  }, refetchInterval: opened ? 30000 : false });
  const staff = useQuery({ queryKey: [...prefix, 'staff'], enabled: opened && tab === 'open' && canManage, queryFn: async () => (await api.get(`${base}/staff`)).data.staff || [] });
  const refresh = async () => { await client.invalidateQueries({ queryKey: ['operationalShifts'] }); await client.invalidateQueries({ queryKey: ['posOrdersByDay'] }); };
  const tabs = [['mine', 'Ca của tôi'], ...(canReadAll ? [['all', 'Ca tại cơ sở'], ['outside', 'Ngoài ca']] : []), ['open', 'Mở ca'], ...(canManage ? [['counters', 'Quầy']] : [])];
  return <><button type="button" className="pos-order-button" onClick={() => setOpened(true)}>Ca vận hành</button>{opened && <BaseModal title="Ca vận hành và giao dịch ngoài ca" maxWidth="max-w-6xl" wrapHeader headerClassName="bg-emerald-700" onClose={() => { setOpened(false); setSelectedShift(null); setSelectedEvent(null); }}>
    <div className="space-y-4 text-text-light dark:text-text-dark"><div role="tablist" aria-label="Quản lý ca" className="flex gap-2 overflow-auto border-b border-border-light dark:border-border-dark">{tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm ${tab === key ? 'border-primary font-semibold text-emerald-700 dark:text-emerald-300' : 'border-transparent'}`} onClick={() => { setTab(key); setPage(1); setSelectedShift(null); setSelectedEvent(null); }}>{label}</button>)}</div>
      {query.isLoading ? <p role="status">Đang tải ca vận hành…</p> : query.isError ? <p role="alert">Không tải được dữ liệu ca. <Button variant="secondary" onClick={() => query.refetch()}>Thử lại</Button></p> : tab === 'counters' ? <CounterSetup counters={query.data?.counters || []} onChange={refresh} /> : tab === 'open' ? <OpenShift key={`open-${tab}`} counters={query.data?.counters || []} staff={staff.data || []} user={user} canManage={canManage} onFinish={async shift => { setTab(String(shift.staffId) === String(user._id || user.id) ? 'mine' : 'all'); setSelectedShift(shift._id); await refresh(); }} /> : tab === 'outside' ? <>
        <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Từng sự kiện tạo đơn, nhận tiền và xác nhận thủ công được kiểm tra riêng; không cộng giá trị tất cả dòng thành doanh thu. Dữ liệu cũ không được tự điền ca ngược.</p>
        <label className="block max-w-sm text-sm">Trạng thái xác minh<select className={inputClassName} value={outsideStatus} onChange={event => { setOutsideStatus(event.target.value); setPage(1); setSelectedEvent(null); }}><option value="open">Chờ OM xác minh</option><option value="confirmed">Đã xác nhận là ngoài ca</option></select></label>
        <p className="text-sm">{query.data?.total || 0} sự kiện</p>
        <div className="space-y-3">{(query.data?.events || []).map(event => <article key={event._id} className={box}><div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="text-sm font-semibold">{eventNames[event.type]} · {posMoney(event.amount)} đ</h4><p className="mt-1 text-sm">{event.counterId?.name || 'Quầy chưa xác định'} · {time(event.allocation.effectiveOccurredAt)}</p><p className="mt-1 text-xs text-text-secondary-light dark:text-text-secondary-dark">{reasonNames[event.allocation.reasonCode] || 'Cần kiểm tra'}{event.orderId ? ` · #${posOrderCode(event.orderId)}` : ''}</p>{event.sourceReason && <p className="mt-2 text-sm">{event.sourceReason}</p>}</div><Button variant="secondary" onClick={() => setSelectedEvent(event)}>{canManage ? 'Xác minh giao dịch' : 'Xem lịch sử xác minh'}</Button></div></article>)}</div>
        {!query.data?.events?.length && <p className="py-6 text-center text-sm">Không có giao dịch trong danh sách này.</p>}
        {selectedEvent && canManage && <AllocateEvent key={selectedEvent._id} event={selectedEvent} user={user} onClose={() => setSelectedEvent(null)} onFinish={async () => { setSelectedEvent(null); await refresh(); }} />}
        {selectedEvent && <AllocationHistory eventId={selectedEvent._id} user={user} />}
      </> : <>
        <label className="block max-w-sm text-sm">Lọc theo ngày bắt đầu ca<input className={inputClassName} type="date" value={date} onChange={event => { setDate(event.target.value); setPage(1); setSelectedShift(null); }} /></label>
        <div className="space-y-3">{(query.data?.shifts || []).map(shift => <article key={shift._id} className={`${box} ${selectedShift === shift._id ? 'bg-emerald-50 dark:bg-emerald-950/30' : ''}`}><div className="flex flex-wrap items-center justify-between gap-3"><div><h4 className="text-sm font-semibold">{shift.staffName} · {shift.counterName} · CA{shift._id.slice(-6).toUpperCase()}</h4><p className="mt-1 text-sm text-text-secondary-light dark:text-text-secondary-dark">{time(shift.openedAt)} → {time(shift.closedAt)}</p><p className="mt-1 text-xs">{shift.status === 'open' ? 'Đang mở' : 'Đã kết thúc'} · Ngày nghiệp vụ {shift.businessDate.split('-').reverse().join('/')}</p></div><Button variant="secondary" onClick={() => setSelectedShift(shift._id)}>Xem ca</Button></div></article>)}</div>
        {!query.data?.shifts?.length && <p className="py-6 text-center text-sm">Chưa có ca trong phạm vi đang chọn. Mở ca mới ở tab Mở ca.</p>}
        {selectedShift && <ShiftDetail key={selectedShift} shiftId={selectedShift} user={user} canManage={canManage} onChange={refresh} />}
      </>}
      {['mine', 'all', 'outside'].includes(tab) && (query.data?.total || 0) > 50 && <nav aria-label="Phân trang ca" className="flex flex-wrap items-center justify-between gap-3"><span className="text-sm">Trang {page}/{Math.ceil(query.data.total / 50)}</span><div className="flex gap-2"><Button variant="secondary" disabled={page === 1} onClick={() => { setPage(value => value - 1); setSelectedShift(null); setSelectedEvent(null); }}>Trang trước</Button><Button variant="secondary" disabled={page >= Math.ceil(query.data.total / 50)} onClick={() => { setPage(value => value + 1); setSelectedShift(null); setSelectedEvent(null); }}>Trang sau</Button></div></nav>}
    </div>
  </BaseModal>}</>;
}
