import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';
import toast from 'react-hot-toast';

export default function PosShiftSelector({ value, onChange, outsideReason, onReasonChange, counterId, onCounterChange }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [opening, setOpening] = useState(false), [openingCash, setOpeningCash] = useState(''), [openingCounter, setOpeningCounter] = useState(''), [busy, setBusy] = useState(false);
  const [operationKey, setOperationKey] = useState(() => crypto.randomUUID());
  const query = useQuery({ queryKey: ['operationalShifts', user?._id, user?.activeBranch, 'options'], queryFn: async () => {
    const [open, counters] = await Promise.all([api.get('/pos-shifts/mine/open'), api.get('/pos-shifts/counters')]);
    return { shifts: open.data.shifts || [], counters: counters.data.counters || [] };
  }, refetchInterval: 15000 });
  const options = query.data?.shifts || [], counters = query.data?.counters || [];
  return <section className="rounded-xl border border-border-light bg-surface-light p-4 text-text-light dark:border-border-dark dark:bg-surface-dark dark:text-text-dark" aria-label="Ca ghi nhận đơn">
    <div className="flex flex-wrap items-end gap-3"><div className="min-w-[180px] flex-1"><FormField id="pos-creation-shift" label="Ca tạo đơn" required><select id="pos-creation-shift" className={inputClassName} value={value} disabled={query.isLoading || query.isError} onChange={event => onChange(event.target.value)}><option value="">{query.isLoading ? 'Đang tải ca…' : 'Chọn ca của tôi'}</option>{options.map(shift => <option key={shift._id} value={shift._id}>{shift.counterName} · CA{shift._id.slice(-6).toUpperCase()} · {new Date(shift.openedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })} · {shift.businessDate.split('-').reverse().join('/')}</option>)}<option value="outside">Ngoài ca — cần giải trình</option></select></FormField></div><Button variant="secondary" onClick={() => { setOpening(previous => !previous); setOperationKey(crypto.randomUUID()); }}>Mở ca nhanh</Button></div>
    {query.isError && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Không tải được danh sách ca. <button type="button" className="underline" onClick={() => query.refetch()}>Thử lại</button></p>}
    {value && value !== 'outside' && !options.some(shift => shift._id === value) && !query.isLoading && <p role="alert" className="mt-2 text-sm text-red-700 dark:text-red-300">Ca đang chọn đã kết thúc hoặc không còn khả dụng. Chọn lại trước khi thanh toán.</p>}
    {value === 'outside' && <div className="mt-3 grid gap-3 sm:grid-cols-2"><FormField id="pos-outside-counter" label="Quầy bán ngoài ca"><select id="pos-outside-counter" className={inputClassName} value={counterId} onChange={event => onCounterChange(event.target.value)}><option value="">Quầy chính</option>{counters.filter(counter => counter.code !== 'MAIN').map(counter => <option key={counter._id} value={counter._id}>{counter.name}</option>)}</select></FormField><FormField id="pos-outside-reason" label="Lý do ngoài ca" required><input id="pos-outside-reason" className={`${inputClassName} placeholder:text-gray-500 dark:placeholder:text-gray-400`} maxLength={2000} value={outsideReason} onChange={event => onReasonChange(event.target.value)} placeholder="Nêu lý do để OM đối chiếu" /></FormField></div>}
    {opening && <form className="mt-4 space-y-3 border-t border-border-light pt-4 dark:border-border-dark" onSubmit={async event => {
      event.preventDefault(); setBusy(true);
      try {
        const { data } = await api.post('/pos-shifts', { operationKey, openingCash: Number(openingCash), ...(openingCounter ? { counterId: openingCounter } : {}) });
        await client.invalidateQueries({ queryKey: ['operationalShifts'] });
        onChange(data.shift._id); setOpening(false); setOpeningCash(''); toast.success('Đã mở ca và chọn cho đơn này');
      } catch (error) { toast.error(error.response?.data?.message || 'Không thể mở ca.'); }
      finally { setBusy(false); }
    }}><p className="text-sm">Ca bắt đầu theo giờ hệ thống. Tiền đầu ca là tiền quỹ, không cộng vào doanh thu.</p><div className="grid gap-3 sm:grid-cols-2"><FormField id="quick-shift-counter" label="Quầy"><select id="quick-shift-counter" className={inputClassName} value={openingCounter} onChange={event => setOpeningCounter(event.target.value)}><option value="">Quầy chính</option>{counters.filter(counter => counter.code !== 'MAIN').map(counter => <option key={counter._id} value={counter._id}>{counter.name}</option>)}</select></FormField><FormField id="quick-shift-opening-cash" label="Tiền mặt đầu ca (đ)" required><input id="quick-shift-opening-cash" className={inputClassName} required type="number" min="0" step="1" value={openingCash} onChange={event => setOpeningCash(event.target.value)} /></FormField></div><Button type="submit" loading={busy}>Xác nhận mở ca nhanh</Button></form>}
  </section>;
}
