import { useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { parseCountedCash, posMoney, posTime } from '../../utils/posOrderPresentation';
import PosReconciliationHistory from './PosReconciliationHistory';

export default function PosDayCashReconciliation({ date, staffId }) {
  const { user } = useAuth();
  const client = useQueryClient();
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [reason, setReason] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const savingRef = useRef(false);
  const queryKey = ['posDayReconciliation', user?._id || user?.id, user?.activeBranch, date, staffId];
  const query = useQuery({ queryKey, queryFn: async () => (await api.get('/pos/day-reconciliation', { params: { date, staffId } })).data, refetchInterval: 30000, refetchIntervalInBackground: false });
  const record = query.data?.record;
  const text = draft ?? (record ? posMoney(record.countedCash) : '');
  const counted = parseCountedCash(text);
  const systemCash = query.data?.systemCash;
  const difference = counted === null || systemCash === undefined ? null : counted - systemCash;
  const save = async () => {
    if (savingRef.current || query.isLoading || query.isError || draft === null) return;
    const amount = parseCountedCash(draft);
    if (amount === null) { setError('Nhập số tiền nguyên không âm.'); return; }
    if (record?.countedCash === amount && record.systemCash === systemCash) { setDraft(null); return; }
    if (record && !reason.trim()) { setError('Nhập lý do bổ sung trước khi lưu bản mới.'); return; }
    savingRef.current = true; setSaving(true); setError('');
    try {
      const { data } = await api.post('/pos/day-reconciliation', { date, staffId, countedCash: amount, expectedSystemCash: systemCash, expectedVersion: record?.version || 0, reason: reason.trim() });
      client.setQueryData(queryKey, previous => ({ ...previous, record: data.record, stale: false }));
      setDraft(null); setReason('');
      await client.invalidateQueries({ queryKey: ['posReconciliationHistory'] });
    } catch (err) {
      setError(err.response?.data?.message || 'Không thể lưu đối soát.');
      if (err.response?.status === 409) await query.refetch();
    } finally { savingRef.current = false; setSaving(false); }
  };
  return <div className="pos-day-reconciliation" aria-label={`Đối soát doanh thu ${date}`}>
    <span className="pos-weight-600" title="Đối soát toàn bộ đơn tiền mặt đã thanh toán trong ngày của nhân viên đang chọn, không phụ thuộc từ khóa tìm kiếm.">Đối soát doanh thu</span>
    <span className="pos-muted">Tiền mặt hệ thống: <b>{query.isLoading ? '…' : query.isError ? 'Không tải được' : `${posMoney(systemCash)} đ`}</b></span>
    <label className="pos-counted-label">Tiền mặt thực tế <input aria-label={`Tiền mặt đếm thực tế ${date}`} title={record ? 'Bổ sung số liệu cần lý do và lưu bản mới' : 'Nhấn Enter hoặc rời ô để lưu đối soát'} inputMode="numeric" placeholder="Số tiền" value={text} disabled={query.isLoading || query.isError || saving} onChange={event => { setDraft(event.target.value); setError(''); }} onBlur={() => { if (!record) save(); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); save(); } }} /></label>
    <span className={`pos-badge ${difference === null ? 'neutral' : difference === 0 && !query.data?.stale ? 'cash' : 'warning'}`} role="status">{difference === null ? 'Chưa đối soát' : query.data?.stale ? 'Số liệu thay đổi · cần kiểm tra lại' : difference === 0 ? 'Khớp tiền mặt · lệch 0 đ' : `Lệch · ${posMoney(difference)} đ`}</span>
    <span className="pos-reconciliation-spacer" />
    <span className="pos-muted pos-close-status">{saving ? 'Đang lưu…' : record ? `${record.closedByName || record.closedBy?.fullName || record.closedBy?.username || 'Nhân viên'} chốt ca ${posTime(record.closedAt)} · chờ OM xác nhận` : 'Chưa chốt ca · Enter để lưu'}</span>
    {record && <button type="button" className="pos-line-action" onClick={() => setShowHistory(true)}>Lịch sử{record.version ? ` · bản ${record.version}` : ''}</button>}
    {record && draft !== null && <div className="pos-reconciliation-amendment"><label>Lý do bổ sung<input aria-label={`Lý do bổ sung đối soát ${date}`} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} placeholder="Giải thích số liệu thay đổi" /></label><button type="button" className="pos-order-button" disabled={saving || !reason.trim()} onClick={save}>Lưu bản bổ sung</button><button type="button" className="pos-line-action" disabled={saving} onClick={() => { setDraft(null); setReason(''); setError(''); }}>Bỏ thay đổi</button></div>}
    {(error || query.isError) && <p className="pos-inline-error" role="alert">{error || 'Không thể tải đối soát.'} {query.isError && <button type="button" onClick={() => query.refetch()}>Thử lại</button>}</p>}
    {showHistory && <PosReconciliationHistory date={date} staffId={staffId} onClose={() => setShowHistory(false)} />}
  </div>;
}
