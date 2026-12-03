import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../../context/AuthContext';
import { customerService } from '../../services/customerService';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import DashboardActivityContent from "./DashboardActivityContent";
import { customerDetailPath } from '../../utils/dashboardInteractions';

const DETAIL_HEADER_CLASS = "bg-background-light dark:bg-background-dark border-b border-border-light dark:border-border-dark !text-text-light dark:!text-text-dark [&_h3]:!text-text-light dark:[&_h3]:!text-text-dark [&_p]:!text-text-muted-light dark:[&_p]:!text-text-muted-dark [&_button]:!text-text-muted-light dark:[&_button]:!text-text-muted-dark [&_button:hover]:!bg-black/5 dark:[&_button:hover]:!bg-white/10";

const money = value => `${Number(value || 0).toLocaleString('vi-VN')} đ`;
const date = value => value && !Number.isNaN(new Date(value).getTime())
  ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa ghi nhận';

export function LongAbsentDetailModal({ onClose }) {
  const [page, setPage] = useState(1);
  const { user, hasPermission } = useAuth();
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboardLongAbsent', user?._id || user?.id, user?.activeBranch, user?.role, user?.permissions, page],
    queryFn: async () => {
      const result = await customerService.getDashboardStats({ detail: 'long-absent', page, limit: 20 });
      if (!result?.success || !Array.isArray(result.data?.longAbsentMembers)) throw new Error('Không thể tải hội viên vắng lâu.');
      return result.data;
    },
  });
  const members = data?.longAbsentMembers || [];
  const totalPages = data?.longAbsentPagination?.totalPages || 1;
  return <BaseModal wrapHeader headerClassName={DETAIL_HEADER_CLASS} title="Hội viên vắng lâu" subtitle="Hợp đồng còn hiệu lực · Trên 14 ngày chưa check-in" maxWidth="max-w-4xl" onClose={onClose}
    footer={totalPages > 1 && <><Button variant="secondary" disabled={page === 1 || isLoading} onClick={() => setPage(value => value - 1)}>Trước</Button><span className="self-center text-sm text-text-muted-light dark:text-text-muted-dark">{page}/{totalPages}</span><Button variant="secondary" disabled={page >= totalPages || isLoading} onClick={() => setPage(value => value + 1)}>Sau</Button></>}>
    {isLoading ? <p role="status" className="py-6 text-sm">Đang tải hội viên vắng lâu...</p>
      : isError ? <div role="alert"><p>Không thể tải hội viên vắng lâu.</p><Button variant="secondary" className="mt-3" onClick={() => refetch()}>Thử lại</Button></div>
      : <><p className="text-sm text-text-muted-light dark:text-text-muted-dark">{data?.longAbsentCount || 0} hội viên vắng lâu</p>
        {members.length ? <div className="overflow-x-auto"><table className="w-full min-w-[640px] text-left text-sm">
          <thead className="app-table-header border-b border-border-light text-xs text-text-muted-light dark:border-border-dark dark:text-text-muted-dark"><tr><th className="p-3">Hội viên</th><th className="p-3">Gói tập</th><th className="p-3">Check-in gần nhất</th><th className="p-3 text-right">Số ngày vắng</th></tr></thead>
          <tbody className="divide-y divide-border-light dark:divide-border-dark">{members.map(member => <tr key={member._id}>
            <td className="p-3">{hasPermission('customer.read') ? <Link className="font-medium underline underline-offset-4" to={customerDetailPath(member)}>{member.name}</Link> : <span className="font-medium">{member.name}</span>}<p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">{member.code} · {member.phone}</p></td>
            <td className="p-3">{member.packageName || '—'}</td><td className="p-3">{date(member.lastCheckIn)}</td><td className="p-3 text-right font-medium tabular-nums">{member.daysAbsent} ngày</td>
          </tr>)}</tbody>
        </table></div> : <p className="py-6 text-sm">Không có hội viên nào vắng quá 14 ngày.</p>}
      </>}
  </BaseModal>;
}

export function PackageRevenueDetailModal({ data, onClose }) {
  const total = data.reduce((sum, item) => sum + Number(item.revenue || 0), 0);
  return <BaseModal wrapHeader headerClassName={DETAIL_HEADER_CLASS} title="Doanh thu theo gói tập" subtitle="Tiền thực thu từ gói tập trong tháng hiện tại · Không gồm doanh thu bán lẻ" maxWidth="max-w-3xl" onClose={onClose}>
    <p className="text-xl font-semibold tabular-nums">{money(total)}</p>
    {data.length ? <div className="overflow-x-auto"><table className="w-full min-w-[480px] text-left text-sm">
      <thead className="app-table-header border-b border-border-light text-xs text-text-muted-light dark:border-border-dark dark:text-text-muted-dark"><tr><th className="p-3">Gói tập</th><th className="p-3 text-right">Doanh thu</th><th className="p-3 text-right">Tỷ trọng</th></tr></thead>
      <tbody className="divide-y divide-border-light dark:divide-border-dark">{data.map(item => <tr key={item.packageName}><td className="p-3">{item.packageName}</td><td className="p-3 text-right font-medium tabular-nums">{money(item.revenue)}</td><td className="p-3 text-right tabular-nums">{total ? (Number(item.revenue || 0) / total * 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 }) : 0}%</td></tr>)}</tbody>
    </table></div> : <p className="py-6 text-sm">Chưa có doanh thu gói tập trong tháng này.</p>}
  </BaseModal>;
}

export function ActivitiesDetailModal({ activities, selected, onClose }) {
  const items = selected ? [selected] : activities;
  return <BaseModal wrapHeader headerClassName={DETAIL_HEADER_CLASS} title={selected ? 'Chi tiết hoạt động' : 'Hoạt động gần đây'} subtitle="Đăng ký, thanh toán và các lượt tập đã được ghi nhận" maxWidth="max-w-3xl" onClose={onClose}>
    {items.length ? <ul className="divide-y divide-border-light dark:divide-border-dark">{items.map(activity => <li key={`${activity.type}-${activity.id}`} className="py-5 first:pt-0">
      <DashboardActivityContent activity={activity} detailed />
    </li>)}</ul> : <p className="py-6 text-sm">Chưa có hoạt động gần đây.</p>}
  </BaseModal>;
}
