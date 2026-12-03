import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import { posDayLabel, posMoney } from '../../utils/posOrderPresentation';

export default function PosReconciliationHistory({ date, staffId, onClose }) {
  const { user } = useAuth();
  const [page, setPage] = useState(1);
  const query = useQuery({ queryKey: ['posReconciliationHistory', user?._id, user?.activeBranch, date, staffId, page], queryFn: async () => (await api.get('/pos/day-reconciliation/history', { params: { date, staffId, page } })).data });
  return <BaseModal title={`Lịch sử đối soát ${posDayLabel(date)}`} maxWidth="max-w-3xl" headerClassName="bg-emerald-700" onClose={onClose}>
    <div className="space-y-4 text-text-light dark:text-text-dark">
      {query.isLoading ? <p role="status">Đang tải lịch sử…</p> : query.isError ? <p role="alert">Không tải được lịch sử. <Button variant="secondary" onClick={() => query.refetch()}>Thử lại</Button></p> : <>
        <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">Mỗi bản giữ nguyên số liệu, người chốt và lý do tại thời điểm lưu. Trạng thái khớp ở đây chỉ áp dụng cho tiền mặt.</p>
        {(query.data?.versions || []).map(record => <article key={record._id} className="rounded-xl border border-border-light p-4 dark:border-border-dark">
          <div className="flex flex-wrap items-center justify-between gap-2"><h4 className="text-sm font-semibold">{record.legacySnapshot ? 'Bản cũ trước lưu phiên bản' : `Bản số ${record.version}`}</h4><span className="text-xs text-text-muted-light dark:text-text-muted-dark">{new Date(record.closedAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · {record.closedByName || record.closedBy?.fullName || record.closedBy?.username || 'Người chốt cũ'}</span></div>
          <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-3">{[['Tiền mặt hệ thống', record.systemCash], ['Tiền mặt thực đếm', record.countedCash], ['Chênh lệch', record.difference]].map(([label, amount]) => <div key={label}><dt className="text-xs text-text-secondary-light dark:text-text-secondary-dark">{label}</dt><dd className="mt-1 font-medium">{posMoney(amount)} đ</dd></div>)}</dl>
          <p className="mt-3 whitespace-pre-wrap text-sm">{record.reason}</p>
        </article>)}
        {!query.data?.versions?.length && <p className="py-8 text-center text-sm">Chưa có bản đối soát.</p>}
        {(query.data?.totalPages || 1) > 1 && <nav aria-label="Phân trang lịch sử" className="flex items-center justify-between gap-3"><span className="text-sm">Trang {page}/{query.data.totalPages}</span><div className="flex gap-2"><Button variant="secondary" disabled={page === 1} onClick={() => setPage(value => value - 1)}>Trang trước</Button><Button variant="secondary" disabled={page >= query.data.totalPages} onClick={() => setPage(value => value + 1)}>Trang sau</Button></div></nav>}
      </>}
    </div>
  </BaseModal>;
}
