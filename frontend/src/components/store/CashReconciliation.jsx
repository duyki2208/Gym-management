import { useEffect, useState, useCallback } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';

const localInput = date => new Date(+date + 7 * 3600000).toISOString().slice(0, 16);
const money = value => Number(value || 0).toLocaleString('vi-VN') + ' đ';
const time = value => new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
const labels = { openingCash: 'Tiền đầu ca', cashIn: 'Thu bổ sung', cashOut: 'Chi tại quầy', handedOver: 'Đã bàn giao', cashRefund: 'Hoàn tiền mặt', countedCash: 'Tiền đếm thực tế' };

export default function CashReconciliation({ sellers = [] }) {
  const [staffId, setStaffId] = useState('');
  const [form, setForm] = useState(() => ({ startAt: new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10) + 'T00:00', endAt: localInput(new Date()), openingCash: '0', cashIn: '0', cashOut: '0', handedOver: '0', cashRefund: '0', countedCash: '0', note: '' }));
  const [preview, setPreview] = useState(null);
  const [records, setRecords] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const dates = () => ({ startAt: new Date(`${form.startAt}:00+07:00`).toISOString(), endAt: new Date(`${form.endAt}:00+07:00`).toISOString() });
  const load = useCallback(async () => { try { const { data } = await api.get('/pos/reconciliations', { params: { staffId } }); setRecords(data.records); } catch { setError('Không thể tải lịch sử đối soát.'); } }, [staffId]);
  useEffect(() => { load(); }, [load]);
  const review = async () => {
    setBusy(true); setError('');
    try { const { data } = await api.get('/pos/reconciliations/preview', { params: { ...dates(), staffId } }); setPreview(data); }
    catch (err) { setPreview(null); setError(err.response?.data?.message || 'Khoảng thời gian không hợp lệ.'); }
    finally { setBusy(false); }
  };
  const expected = Number(form.openingCash) + (preview?.totals.cashPaid || 0) + Number(form.cashIn) - Number(form.cashOut) - Number(form.handedOver) - Number(form.cashRefund);
  return <section className="space-y-4 p-4 text-text-light dark:text-text-dark">
    <div><h2 className="font-semibold">Đối soát tiền mặt theo người bán</h2><p className="mt-1 text-sm text-text-muted-light dark:text-text-muted-dark">Đối soát đơn POS của người bán được chọn, theo giờ thanh toán tại Việt Nam. Mốc kết thúc không bao gồm trong ca. Các khoản ngoài POS nhập riêng và ghi rõ lý do.</p></div>
    {sellers.length > 0 && <FormField id="reconciliation-seller" label="Người bán"><select id="reconciliation-seller" className={inputClassName} value={staffId} onChange={e => { setStaffId(e.target.value); setPreview(null); }}><option value="">Tài khoản của tôi</option>{sellers.map(seller => <option key={seller._id} value={seller._id}>{seller.fullName || seller.username}</option>)}</select></FormField>}
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault(); setBusy(true); setError('');
      try { await api.post('/pos/reconciliations', { ...form, ...dates(), staffId }); toast.success('Đã lưu biên bản đối soát'); await load(); }
      catch (err) { setError(err.response?.data?.message || 'Không thể lưu đối soát.'); }
      finally { setBusy(false); }
    }}>
      <div className="grid gap-3 sm:grid-cols-2">{['startAt', 'endAt'].map(key => <FormField key={key} id={key} label={key === 'startAt' ? 'Bắt đầu ca' : 'Kết thúc ca'} required><input id={key} className={inputClassName} type="datetime-local" required value={form[key]} onChange={e => { setForm({ ...form, [key]: e.target.value }); setPreview(null); }} /></FormField>)}</div>
      <Button variant="secondary" loading={busy} onClick={review}>Tải đơn trong ca</Button>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{Object.entries(labels).map(([key, label]) => <FormField key={key} id={key} label={`${label} (VNĐ)`} required><input id={key} type="number" required min="0" step="1" className={inputClassName} value={form[key]} onChange={e => setForm({ ...form, [key]: e.target.value })} /></FormField>)}</div>
      {preview && <div className="space-y-2 rounded-lg border border-border-light p-4 text-sm dark:border-border-dark"><p>{preview.totals.totalOrders} đơn đã thanh toán · Tiền mặt: <strong>{money(preview.totals.cashPaid)}</strong> · Chuyển khoản: {money(preview.totals.bankPaid)}</p><p>Tiền mặt dự kiến: <strong>{money(expected)}</strong> · Chênh lệch: <strong>{money(Number(form.countedCash) - expected)}</strong></p><ul className="max-h-48 space-y-2 overflow-y-auto">{preview.orders.map(order => <li key={order._id} className="border-t border-border-light pt-2 dark:border-border-dark">XBH{order._id.slice(-8).toUpperCase()} · {time(order.paidAt || order.createdAt)} · {money(order.totalAmount)} · {order.paymentMethod}<p className="text-xs">{order.details.map(item => `${item.product?.name || 'Sản phẩm'} × ${item.quantity}`).join(', ')}</p></li>)}</ul></div>}
      <FormField id="reconciliation-note" label="Giải trình chênh lệch / thu chi ngoài POS"><textarea id="reconciliation-note" maxLength={2000} className={inputClassName} value={form.note} onChange={e => setForm({ ...form, note: e.target.value })} /></FormField>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <Button type="submit" loading={busy} disabled={!preview}>Lưu biên bản đối soát</Button>
    </form>
    <div className="space-y-3 border-t border-border-light pt-4 dark:border-border-dark"><h3 className="font-semibold">50 biên bản gần nhất</h3>{!records.length && <p className="text-sm">Chưa có biên bản đối soát.</p>}{records.map(record => <article key={record._id} className="rounded-lg border border-border-light p-3 text-sm dark:border-border-dark"><p>{time(record.startAt)} – {time(record.endAt)}</p><p>Dự kiến: {money(record.expectedCash)} · Thực tế: {money(record.countedCash)} · Chênh lệch: {money(record.difference)}</p><p className="text-xs">{record.totalOrders} đơn · Tiền mặt {money(record.cashPaid)} · Chuyển khoản {money(record.bankPaid)} · Lưu lúc {time(record.createdAt)}</p>{record.note && <p className="mt-1 break-words">{record.note}</p>}</article>)}</div>
  </section>;
}
