import { useCallback, useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';

export default function StaffKpiPanel({ staff }) {
  const { hasPermission } = useAuth();
  const [month, setMonth] = useState(() => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7));
  const [data, setData] = useState(null);
  const [targets, setTargets] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const supported = ['pt', 'sale', 'sm'].includes(staff.role);
  const [year, monthNumber] = month.split('-').map(Number);
  const load = useCallback(async () => {
    if (!supported || !monthNumber || !year) return;
    setData(null); setError('');
    try {
      const response = await api.get(`/kpi/${staff._id || staff.id}`, { params: { month: monthNumber, year } });
      const kpi = response.data.data.kpi;
      setData(kpi);
      setTargets(staff.role === 'pt' ? { ptSessionTarget: kpi.target, ptRevenueTarget: kpi.revenue.target } : { saleRevenueTarget: kpi.revenue.target, saleNewContractTarget: kpi.newContracts.target, saleRenewTarget: kpi.renewContracts.target });
    } catch (err) { setError(err.response?.data?.message || 'Không thể tải KPI.'); }
  }, [supported, monthNumber, year, staff._id, staff.id, staff.role]);
  useEffect(() => { load(); }, [load]);
  if (!supported) return null;
  const metrics = data ? staff.role === 'pt' ? [['ptSessionTarget', 'Buổi dạy', data], ['ptRevenueTarget', 'Doanh thu bán gói PT (VNĐ)', data.revenue]] : [['saleRevenueTarget', 'Doanh thu (VNĐ)', data.revenue], ['saleNewContractTarget', 'Hợp đồng mới', data.newContracts], ['saleRenewTarget', 'Hợp đồng tái ký', data.renewContracts]] : [];
  return <section className="space-y-3 rounded-lg border border-border-light p-4 text-text-light dark:border-border-dark dark:text-text-dark">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">KPI tháng</h3><input type="month" aria-label="Tháng KPI" className={`${inputClassName} !w-auto`} value={month} onChange={e => setMonth(e.target.value)} /></div>
    <p className="text-xs text-text-muted-light dark:text-text-muted-dark">Doanh thu thực thu theo người bán hợp đồng, trừ hoàn tiền. Chỉ tiêu 0 nghĩa là chưa giao.</p>
    {error ? <p role="alert" className="text-sm">{error}</p> : !data ? <p role="status">Đang tải...</p> : <form className="space-y-3" onSubmit={async e => {
      e.preventDefault(); setBusy(true);
      try { await api.post('/kpi/target', { staffId: staff._id || staff.id, month: monthNumber, year, ...targets }); toast.success('Đã lưu chỉ tiêu tháng'); await load(); window.dispatchEvent(new Event('app-data-changed')); }
      catch (err) { toast.error(err.response?.data?.message || 'Không thể lưu chỉ tiêu.'); }
      finally { setBusy(false); }
    }}>
      {metrics.map(([key, label, item]) => <FormField key={key} id={`kpi-${key}`} label={label} helpText={`Thực đạt: ${Number(item.achieved).toLocaleString('vi-VN')} · ${item.configured ? `${item.percentage}% · Còn thiếu ${Number(item.remaining).toLocaleString('vi-VN')}` : 'Chưa giao chỉ tiêu'}`}><input id={`kpi-${key}`} className={inputClassName} type="number" min="0" step="1" required disabled={!hasPermission('kpi.manage') || busy} value={targets[key] ?? 0} onChange={e => setTargets({ ...targets, [key]: e.target.value })} /></FormField>)}
      {hasPermission('kpi.manage') && <Button type="submit" loading={busy}>Lưu chỉ tiêu riêng</Button>}
    </form>}
  </section>;
}
