import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { notificationService } from '../../services/notificationService';
import { useAuth } from '../../context/AuthContext';
import Button from '../common/Button';

export default function SaleSuggestions() {
  const { user, hasPermission } = useAuth();
  const navigate = useNavigate();
  const enabled = user?.role === 'sale' && hasPermission('customer.read');
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['saleSuggestions', user?.activeBranch, user?._id],
    queryFn: notificationService.getSaleSuggestions, enabled, refetchInterval: 5 * 60 * 1000,
  });
  if (!enabled) return null;
  const suggestions = data?.suggestions || [];
  return <section className="rounded-lg border border-border-light bg-surface-light dark:border-border-dark dark:bg-surface-dark">
    <div className="border-b border-border-light p-4 dark:border-border-dark">
      <h2 className="text-sm font-semibold text-text-light dark:text-text-dark">Gợi ý chăm sóc khách hàng</h2>
      <p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">Gói tháng còn tối đa 14 ngày trước hạn hoặc từ 14 ngày chưa tập. Nhân viên tự chọn cách chăm sóc.</p>
    </div>
    {isLoading ? <p className="p-4 text-sm text-text-muted-light dark:text-text-muted-dark">Đang tải gợi ý...</p>
      : isError ? <div className="flex items-center justify-between gap-3 p-4"><p role="alert" className="text-sm text-red-700 dark:text-red-300">Không thể tải gợi ý chăm sóc.</p><Button variant="secondary" size="sm" onClick={() => refetch()}>Thử lại</Button></div>
      : suggestions.length === 0 ? <p className="p-4 text-sm text-text-muted-light dark:text-text-muted-dark">Chưa có khách hàng cần gợi ý chăm sóc.</p>
      : <div className="custom-scrollbar max-h-80 overflow-y-auto divide-y divide-border-light dark:divide-border-dark">
        {suggestions.map(item => <div key={item.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1"><p className="break-words text-sm font-medium text-text-light dark:text-text-dark">{item.title} <span className="font-normal text-text-muted-light dark:text-text-muted-dark">· {item.code}</span></p><p className="mt-1 text-sm text-text-muted-light dark:text-text-muted-dark">{item.subtitle}</p></div>
          <Button size="sm" variant="secondary" onClick={() => navigate(item.path)}>Xem khách hàng</Button>
        </div>)}
      </div>}
    {suggestions.length >= 50 && <p className="border-t border-border-light p-3 text-xs text-text-muted-light dark:border-border-dark dark:text-text-muted-dark">Hiển thị tối đa 50 khách được ưu tiên theo hạn gói.</p>}
  </section>;
}
