import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';
import toast from 'react-hot-toast';
import InventoryPaymentReviewPanel from './InventoryPaymentReviewPanel';

const base = '/inventory-ledger';
const box = 'rounded-xl border border-border-light bg-surface-light p-4 dark:border-border-dark dark:bg-surface-dark';
const th = 'px-4 py-3 text-left text-xs font-medium text-text-secondary-light dark:text-text-secondary-dark';
const td = 'border-t border-border-light px-4 py-3 text-sm dark:border-border-dark';
const names = { opening: 'Khai mở', import: 'Nhập hàng', reserve: 'Giữ hàng', consume: 'Bán từ hàng giữ', release: 'Nhả hàng', expire: 'Hết hạn giữ', cash_sale: 'Bán tiền mặt', adjust: 'Điều chỉnh', transfer: 'Chuyển vị trí', reverse: 'Đảo dòng' };

function Opening({ onFinish }) {
  const preview = useQuery({ queryKey: ['inventoryOpeningPreview'], queryFn: async () => (await api.get(`${base}/opening-preview`)).data, refetchOnWindowFocus: false });
  const [counts, setCounts] = useState({});
  const [verified, setVerified] = useState({});
  const [settings, setSettings] = useState({ holdMinutes: '', maxBackdateMinutes: '', reasonThresholdMinutes: '', reason: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async event => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      await api.post(`${base}/opening`, { ...settings, holdMinutes: Number(settings.holdMinutes), maxBackdateMinutes: Number(settings.maxBackdateMinutes), reasonThresholdMinutes: Number(settings.reasonThresholdMinutes), counts: preview.data.products.map(p => ({ productId: p._id, quantity: Number(counts[p._id]), expectedLegacyQuantity: p.stockQuantity })), verifiedPendingOrderIds: Object.keys(verified).filter(key => verified[key]) });
      toast.success('Đã khai mở sổ ở chế độ đối chiếu song song'); await onFinish();
    } catch (err) { setError(err.response?.data?.message || 'Không thể khai mở sổ.'); }
    finally { setBusy(false); }
  };
  if (preview.isLoading) return <p role="status">Đang tải dữ liệu kiểm kê…</p>;
  if (preview.isError) return <p role="alert">Không thể tải dữ liệu kiểm kê. <button type="button" onClick={() => preview.refetch()}>Thử lại</button></p>;
  const products = preview.data?.products || [], pending = preview.data?.pendingOrders || [];
  return <form onSubmit={submit} className="space-y-5">
    <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Nhập số đếm thực tế sau khi kiểm kê. Sổ mới dùng để đối chiếu; số tồn vận hành hiện tại chưa được thay thế. Nếu có giao dịch trong lúc kiểm kê, cần tải lại dữ liệu và kiểm tra trước khi khai mở.</p>
    <div className="max-h-72 overflow-auto rounded-lg border border-border-light dark:border-border-dark"><table className="w-full"><thead className="app-table-header"><tr><th className={th}>Sản phẩm</th><th className={th}>Tồn khả dụng hiện tại</th><th className={th}>Tồn vật lý thực đếm</th></tr></thead><tbody>{products.map(p => <tr key={p._id}><td className={td}>{p.name}{p.isActive === false && ' · Đã ngừng bán'}</td><td className={td}>{p.stockQuantity}</td><td className={td}><input className={inputClassName} type="number" min="0" step="1" required aria-label={`Kiểm đếm ${p.name}`} value={counts[p._id] ?? ''} onChange={event => setCounts({ ...counts, [p._id]: event.target.value })} /></td></tr>)}</tbody></table></div>
    {pending.length > 0 && <fieldset className={box}><legend className="px-1 text-sm font-semibold">Xác minh đơn QR đang chờ</legend><p className="mb-3 text-sm">Chỉ xác nhận khi hàng chưa giao và vẫn cần giữ cho đơn. Hủy hoặc giải quyết các đơn khác trước khi khai mở.</p>{pending.map(order => <label key={order._id} className="mb-3 flex items-start gap-3 text-sm"><input type="checkbox" required checked={!!verified[order._id]} onChange={event => setVerified({ ...verified, [order._id]: event.target.checked })} /><span>#{String(order._id).slice(-8).toUpperCase()} · {order.totalAmount.toLocaleString('vi-VN')} đ<br />{order.details.map(line => `${line.product?.name || 'Sản phẩm'} × ${line.quantity}`).join(', ')}</span></label>)}</fieldset>}
    <div className="grid gap-4 sm:grid-cols-3">{[['holdMinutes', 'Thời hạn giữ QR (phút)', 1], ['maxBackdateMinutes', 'Giới hạn ghi lùi (phút)', 0], ['reasonThresholdMinutes', 'Ngưỡng cần giải trình (phút)', 0]].map(([key, label, min]) => <FormField key={key} id={key} label={label} required><input id={key} className={inputClassName} type="number" min={min} step="1" required value={settings[key]} onChange={event => setSettings({ ...settings, [key]: event.target.value })} /></FormField>)}</div>
    <FormField id="opening-reason" label="Căn cứ kiểm kê và người xác nhận" required><textarea id="opening-reason" className={inputClassName} required maxLength={2000} value={settings.reason} onChange={event => setSettings({ ...settings, reason: event.target.value })} /></FormField>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}
    <Button type="submit" loading={busy} disabled={!products.length}>Xác nhận khai mở để đối chiếu</Button>
  </form>;
}

function Adjustment({ balances, locations, onFinish }) {
  const [form, setForm] = useState({ productId: '', locationId: '', quantityDelta: '', reason: '', affectedPeriod: '' });
  const [operationKey] = useState(() => crypto.randomUUID());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const products = [...new Map(balances.filter(row => row.productId?._id).map(row => [row.productId._id, row.productId])).values()];
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault(); setBusy(true); setError('');
    try { await api.post(`${base}/adjustments`, { ...form, operationKey, quantityDelta: Number(form.quantityDelta) }); toast.success('Đã ghi điều chỉnh kho và lưu lý do'); await onFinish(); }
    catch (err) { setError(err.response?.data?.message || 'Không thể điều chỉnh.'); }
    finally { setBusy(false); }
  }}><p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Dùng số dương để tăng, số âm để giảm. Không sửa hay xóa các dòng lịch sử.</p>
    <FormField id="adjust-product" label="Sản phẩm" required><select id="adjust-product" className={inputClassName} required value={form.productId} onChange={event => setForm({ ...form, productId: event.target.value })}><option value="">Chọn sản phẩm</option>{products.map(p => <option key={p._id} value={p._id}>{p.name}</option>)}</select></FormField>
    <FormField id="adjust-location" label="Vị trí" required><select id="adjust-location" className={inputClassName} required value={form.locationId} onChange={event => setForm({ ...form, locationId: event.target.value })}><option value="">Chọn vị trí</option>{locations.map(location => <option key={location._id} value={location._id}>{location.name}</option>)}</select></FormField>
    <FormField id="adjust-quantity" label="Số lượng điều chỉnh" required><input id="adjust-quantity" className={inputClassName} type="number" step="1" required value={form.quantityDelta} onChange={event => setForm({ ...form, quantityDelta: event.target.value })} /></FormField>
    <FormField id="adjust-reason" label="Lý do và chứng từ liên quan" required><textarea id="adjust-reason" className={inputClassName} required maxLength={2000} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} /></FormField>
    <FormField id="adjust-period" label="Kỳ cũ bị ảnh hưởng (nếu có)"><input id="adjust-period" className={inputClassName} type="month" value={form.affectedPeriod} onChange={event => setForm({ ...form, affectedPeriod: event.target.value })} /></FormField>
    {error && <p role="alert" className="text-sm text-red-600 dark:text-red-300">{error}</p>}<Button type="submit" loading={busy}>Ghi điều chỉnh</Button>
  </form>;
}

export default function InventoryLedgerPanel({ onChange }) {
  const { user, hasPermission } = useAuth();
  const client = useQueryClient();
  const [opened, setOpened] = useState(false), [tab, setTab] = useState('balances'), [busy, setBusy] = useState(false);
  const [resolving, setResolving] = useState(null), [resolutionReason, setResolutionReason] = useState(''), [outcome, setOutcome] = useState('explained');
  const canRead = hasPermission('inventory.read'), canManage = hasPermission('product.manage');
  const canFinance = ['admin', 'om', 'accountant', 'manager'].includes(user?.role) && hasPermission('pos.read_all');
  const prefix = ['inventoryLedger', user?._id, user?.activeBranch];
  const query = useQuery({ queryKey: [...prefix, opened], enabled: opened && canRead, queryFn: async () => {
    const responses = await Promise.all(['status', 'balances', 'locations', 'entries', 'exceptions'].map(path => api.get(`${base}/${path}`)));
    return Object.assign({}, ...responses.map(response => response.data));
  }, refetchInterval: opened ? 30000 : false });
  const refresh = async () => { await client.invalidateQueries({ queryKey: ['inventoryLedger'] }); onChange?.(); };
  const run = async path => { setBusy(true); try { await api.post(`${base}/${path}`); await refresh(); toast.success(path === 'replay' ? 'Đã xử lý hàng đợi' : 'Đã lưu kết quả đối chiếu'); } catch (err) { toast.error(err.response?.data?.message || 'Không thể thực hiện.'); } finally { setBusy(false); } };
  if (!canRead) return null;
  const data = query.data || {}, locations = new Map((data.locations || []).map(location => [location._id, location.name]));
  const tabs = [['balances', 'Số dư'], ['entries', 'Lịch sử'], ['exceptions', 'Chênh lệch'], ...(canFinance ? [['payments', 'Khoản thu']] : []), ...(canManage && data.control ? [['adjust', 'Điều chỉnh']] : []), ...(user?.role === 'admin' && !data.control && query.isSuccess ? [['opening', 'Khai mở sổ']] : [])];
  return <><div className={`${box} flex flex-wrap items-center justify-between gap-3`}><div><h2 className="text-sm font-semibold">Sổ kho và kiểm kê</h2><p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">Theo dõi tồn vật lý, hàng đang giữ và các chênh lệch.</p></div><Button variant="secondary" onClick={() => setOpened(true)}>Mở sổ kho</Button></div>
    {opened && <BaseModal title="Sổ kho và kiểm kê" headerClassName="bg-emerald-700" maxWidth="max-w-6xl" onClose={() => { setOpened(false); setTab('balances'); }}>
      {query.isLoading ? <p role="status">Đang tải sổ kho…</p> : query.isError ? <p role="alert">Không thể tải sổ kho. <button onClick={() => query.refetch()}>Thử lại</button></p> : <div className="space-y-4 text-text-light dark:text-text-dark">
        <div className={`${box} flex flex-wrap items-center justify-between gap-3`}><div><p className="font-semibold">{!data.control ? 'Chưa khai mở sổ' : data.control.mode === 'shadow' ? 'Đang đối chiếu song song' : 'Sổ kho chính thức'}</p><p className="mt-1 text-sm">{data.backlog || 0} sự kiện chờ · {data.openExceptions || 0} ngoại lệ chưa xử lý</p>{data.comparison && <p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">Đối chiếu gần nhất: {new Date(data.comparison.checkedAt).toLocaleString('vi-VN')}</p>}</div>{canManage && data.control && <div className="flex flex-wrap gap-2"><Button variant="secondary" disabled={busy} onClick={() => run('replay')}>Xử lý hàng đợi</Button><Button variant="secondary" disabled={busy || data.backlog > 0} onClick={() => run('compare')}>Đối chiếu ngay</Button></div>}</div>
        <div role="tablist" aria-label="Nội dung sổ kho" className="flex gap-2 overflow-auto border-b border-border-light dark:border-border-dark">{tabs.map(([key, label]) => <button key={key} type="button" role="tab" aria-selected={tab === key} className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm ${tab === key ? 'border-primary font-semibold text-emerald-700 dark:text-emerald-300' : 'border-transparent'}`} onClick={() => setTab(key)}>{label}</button>)}</div>
        {tab === 'payments' ? <InventoryPaymentReviewPanel onChange={refresh} /> : tab === 'opening' ? <Opening onFinish={async () => { setTab('balances'); await refresh(); }} /> : tab === 'adjust' ? <Adjustment balances={data.balances || []} locations={data.locations || []} onFinish={async () => { setTab('balances'); await refresh(); }} /> : tab === 'balances' ? <div className="overflow-auto"><table className="w-full min-w-[640px]"><thead className="app-table-header"><tr>{['Sản phẩm', 'Vị trí', 'Tồn vật lý', 'Đang giữ', 'Khả dụng'].map(label => <th key={label} className={th}>{label}</th>)}</tr></thead><tbody>{(data.balances || []).map(row => <tr key={row._id}><td className={td}>{row.productId?.name || 'Sản phẩm đã xóa trước áp dụng sổ'}</td><td className={td}>{locations.get(row.locationId) || row.locationId}</td><td className={td}>{row.physicalQuantity}</td><td className={td}>{row.reservedQuantity}</td><td className={td}>{row.availableQuantity}</td></tr>)}</tbody></table>{!data.balances?.length && <p className="p-6 text-center text-sm">Chưa có số dư kiểm kê.</p>}</div> : tab === 'entries' ? <div className="overflow-auto"><p className="mb-3 text-xs text-text-muted-light dark:text-text-muted-dark">100 dòng mới nhất. Mọi thay đổi được ghi thêm, không ghi đè.</p><table className="w-full min-w-[640px]"><thead className="app-table-header"><tr>{['Thời điểm phát sinh', 'Nghiệp vụ', 'Mã sản phẩm', 'Vật lý', 'Giữ', 'Lý do'].map(label => <th key={label} className={th}>{label}</th>)}</tr></thead><tbody>{(data.entries || []).map(row => <tr key={row._id}><td className={td}>{new Date(row.occurredAt).toLocaleString('vi-VN')}</td><td className={td}>{names[row.type] || row.type}</td><td className={td}>{String(row.productId).slice(-8).toUpperCase()}</td><td className={td}>{row.physicalDelta}</td><td className={td}>{row.reservedDelta}</td><td className={td}>{row.reason || '—'}</td></tr>)}</tbody></table>{!data.entries?.length && <p className="p-6 text-center text-sm">Chưa có dòng biến động.</p>}</div> : <div className="space-y-3">{(data.exceptions || []).map(row => <div key={row._id} className={box}><p className="text-sm font-semibold">{({ stock_mismatch: 'Chênh lệch tồn kho', shadow_invariant: 'Số dư đối chiếu không hợp lệ', shadow_replay_failed: 'Sự kiện chưa ghi được vào sổ', payment_manual_unmatched: 'Xác nhận thủ công chưa khớp sao kê', payment_needs_review: 'Khoản tiền cần xác minh', payment_event_conflict: 'Giao dịch cùng mã có nội dung khác' })[row.type] || row.type}</p><p className="mt-1 text-sm">{row.details?.difference !== undefined ? `Chênh lệch: ${row.details.difference}` : row.details?.amount !== undefined ? `Tiền đã ghi nhận: ${Number(row.details.amount).toLocaleString('vi-VN')} đ · Mã đơn: ${String(row.sourceId).slice(-8).toUpperCase()}` : `Mã nguồn: ${row.sourceId || '—'}`}</p><p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">Cần xác minh nguyên nhân và chứng từ trước khi xác nhận xử lý. Việc ghi kết quả không tự hoàn tiền hay thu bồi hoàn.</p>{row.type.startsWith('payment_') ? <p className="mt-2 text-sm">{canFinance ? <button type="button" className="underline" onClick={() => setTab('payments')}>Xử lý kèm chứng từ tại tab Khoản thu</button> : 'Quản lý phụ trách tài chính cần kiểm tra khoản thu này.'}</p> : canManage && (resolving === row._id ? <form className="mt-3 space-y-3" onSubmit={async event => { event.preventDefault(); setBusy(true); try { await api.post(`${base}/exceptions/${row._id}/resolve`, { reason: resolutionReason, outcome }); setResolving(null); await refresh(); toast.success('Đã lưu kết quả xử lý'); } catch (err) { toast.error(err.response?.data?.message || 'Không thể xác nhận xử lý.'); } finally { setBusy(false); } }}><label className="block text-sm">Kết quả xử lý<select className={inputClassName} value={outcome} onChange={event => setOutcome(event.target.value)}>{[['explained','Đã xác minh, có giải trình'],['loss_recorded','Đã ghi nhận hao hụt'],['compensated','Đã ghi khoản bồi hoàn riêng'],['stock_adjusted','Đã có phiếu điều chỉnh kho'],['refunded','Đã hoàn tiền'],['fulfilled','Đã cấp đủ hàng'],['exchanged','Đã đổi sản phẩm']].map(([key,label]) => <option key={key} value={key}>{label}</option>)}</select></label><label className="block text-sm">Giải trình và mã chứng từ<textarea required maxLength={2000} className={inputClassName} value={resolutionReason} onChange={event => setResolutionReason(event.target.value)} /></label><div className="flex gap-2"><Button type="submit" loading={busy}>Xác nhận kết quả xử lý</Button><Button variant="secondary" onClick={() => setResolving(null)}>Quay lại</Button></div></form> : <Button variant="secondary" className="mt-3" onClick={() => { setResolving(row._id); setResolutionReason(''); setOutcome('explained'); }}>Ghi kết quả xử lý</Button>)}</div>)}{!data.exceptions?.length && <p className="p-6 text-center text-sm">Không có ngoại lệ đang mở.</p>}</div>}
      </div>}
    </BaseModal>}
  </>;
}
