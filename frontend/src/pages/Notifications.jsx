import toast from 'react-hot-toast';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { Bell, Search, RefreshCw, AlertCircle, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import PageHeader from '../components/common/PageHeader';
import Button from '../components/common/Button';
import { useNotifications } from '../hooks/useNotifications';
import { NOTIFICATION_CATEGORIES, getNotificationMeta, formatNotificationDate, filterNotifications } from '../utils/notificationPresentation';

const PAGE_SIZE = 10;

export default function Notifications() {
  const { notifications, unreadCount, markRead, hide, isLoading, isError, isFetching, refetch, dataUpdatedAt } = useNotifications();
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');
  const [priorityOnly, setPriorityOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [markingRead, setMarkingRead] = useState(false);
  const counts = notifications.reduce((result, notification) => {
    const group = getNotificationMeta(notification).category;
    result[group] = (result[group] || 0) + 1;
    return result;
  }, {});
  const filtered = filterNotifications(notifications, { search, category, priorityOnly });
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pageNumbers = [...new Set([1, currentPage - 1, currentPage, currentPage + 1, pageCount])]
    .filter(number => number >= 1 && number <= pageCount).sort((left, right) => left - right);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const urgentCount = notifications.filter(item => item.severity === 'high').length;
  const resetFilters = () => { setSearch(''); setCategory('all'); setPriorityOnly(false); setPage(1); };

  return <div className="space-y-5 font-display">
    <PageHeader title="Thông báo" meta="Nội bộ" icon={Bell}
      description="Theo dõi các nhắc nhở và việc cần chú ý tại chi nhánh hiện tại."
      actions={<><Button variant="secondary" disabled={!unreadCount || markingRead} onClick={async () => { setMarkingRead(true); try { await markRead(notifications); } finally { setMarkingRead(false); } }}>Đánh dấu đã đọc</Button><Button variant="secondary" icon={RefreshCw} loading={isFetching} onClick={() => refetch()}>Làm mới</Button></>} />

    {isError ? <section role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 dark:border-red-800 dark:bg-red-950">
      <h2 className="font-medium text-red-800 dark:text-red-200">Không thể tải thông báo</h2>
      <p className="mt-1 text-sm text-red-700 dark:text-red-300">Vui lòng kiểm tra kết nối và thử lại.</p>
      <Button variant="secondary" className="mt-4" onClick={() => refetch()} loading={isFetching}>Thử lại</Button>
    </section> : <>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-text-muted-light dark:text-text-muted-dark" aria-live="polite">
        <p>{isLoading ? 'Đang tải thông báo...' : <><strong className="font-semibold text-text-light dark:text-text-dark">{notifications.length}</strong> thông báo hiện có{urgentCount > 0 && <> · <span className="text-red-700 dark:text-red-300">{urgentCount} cần ưu tiên</span></>}</>}</p>
        {dataUpdatedAt > 0 && <p className="text-xs">Cập nhật lúc {new Date(dataUpdatedAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}</p>}
      </div>

      <section aria-label="Danh sách thông báo" className="overflow-hidden rounded-lg border border-border-light bg-surface-light dark:border-border-dark dark:bg-surface-dark">
        <div className="space-y-4 border-b border-border-light p-4 dark:border-border-dark sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row">
            <div className="relative min-w-0 flex-1">
              <Search size={17} className="absolute left-3 top-3 text-text-muted-light dark:text-text-muted-dark" />
              <input type="search" aria-label="Tìm thông báo" placeholder="Tìm thông báo..." value={search}
                onChange={event => { setSearch(event.target.value); setPage(1); }}
                className="h-10 w-full rounded-lg border border-border-light bg-surface-light pl-10 pr-3 text-sm text-text-light outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 dark:border-border-dark dark:bg-surface-dark dark:text-text-dark placeholder:text-text-muted-light dark:placeholder:text-text-muted-dark" />
            </div>
            <button type="button" aria-pressed={priorityOnly} onClick={() => { setPriorityOnly(value => !value); setPage(1); }}
              className={`flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border px-3 text-sm font-medium ${priorityOnly ? 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200' : 'border-border-light text-text-muted-light hover:bg-background-light dark:border-border-dark dark:text-text-muted-dark dark:hover:bg-white/5'}`}>
              <AlertCircle size={16} />Cần ưu tiên
            </button>
          </div>
          <div role="group" aria-label="Lọc loại thông báo" className="custom-scrollbar flex gap-2 overflow-x-auto pb-1">
            {Object.entries({ all: 'Tất cả', ...NOTIFICATION_CATEGORIES })
              .filter(([key]) => key === 'all' || counts[key] || key === category)
              .map(([key, label]) => <button key={key} type="button" aria-pressed={category === key}
                onClick={() => { setCategory(key); setPage(1); }}
                className={`shrink-0 whitespace-nowrap rounded-lg px-3 py-2 text-sm transition-colors ${category === key ? 'bg-gray-100 font-medium text-text-light dark:bg-gray-700 dark:text-text-dark' : 'text-text-muted-light hover:bg-gray-50 dark:text-text-muted-dark dark:hover:bg-white/5'}`}>
                {label} <span className="ml-1 text-xs">{key === 'all' ? notifications.length : counts[key] || 0}</span>
              </button>)}
          </div>
        </div>

        {isLoading ? <div role="status" className="space-y-5 p-5" aria-label="Đang tải thông báo">
          {[1, 2, 3].map(index => <div key={index} className="animate-pulse space-y-3"><div className="h-4 w-1/3 rounded bg-gray-100 dark:bg-gray-700" /><div className="h-4 w-3/4 rounded bg-gray-100 dark:bg-gray-700" /></div>)}
        </div> : visible.length === 0 ? <div className="px-5 py-14 text-center">
          <Bell size={30} className="mx-auto text-text-muted-light dark:text-text-muted-dark" />
          <h2 className="mt-3 font-medium text-text-light dark:text-text-dark">{notifications.length === 0 ? 'Chưa có thông báo' : 'Không có thông báo phù hợp'}</h2>
          <p className="mt-1 text-sm text-text-muted-light dark:text-text-muted-dark">{notifications.length === 0 ? 'Các nhắc nhở phù hợp với quyền của bạn sẽ xuất hiện tại đây.' : 'Thử thay đổi từ khóa hoặc bộ lọc.'}</p>
          {notifications.length > 0 && <Button variant="secondary" className="mt-4" onClick={resetFilters}>Xóa bộ lọc</Button>}
        </div> : <ul className="divide-y divide-border-light dark:divide-border-dark">
          {visible.map(notification => {
            const meta = getNotificationMeta(notification);
            const expiry = ['sale_renewal', 'expiring_customer'].includes(notification.type) && formatNotificationDate(notification.endDate);
            return <li key={`${notification.type}-${notification.id}`} className="flex items-start gap-3 p-4 sm:gap-4 sm:p-5">
              <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${meta.iconClass}`}><Bell size={18} /></div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="text-text-muted-light dark:text-text-muted-dark">{meta.label}</span>
                  <span className="text-text-muted-light dark:text-text-muted-dark">{notification.readAt ? "Đã đọc" : "Chưa đọc"}</span>
                  {notification.severity === 'high' && <span className="rounded-md bg-red-50 px-2 py-1 font-medium text-red-700 dark:bg-red-950 dark:text-red-300">Cần ưu tiên</span>}
                </div>
                <h2 className="mt-1.5 break-words text-sm font-semibold text-text-light dark:text-text-dark">{notification.title}</h2>
                <p className="mt-1 break-words text-pretty text-sm text-text-muted-light dark:text-text-muted-dark">{notification.subtitle}</p>
                {expiry && <p className="mt-2 text-xs text-text-muted-light dark:text-text-muted-dark">Hạn gói: {expiry}</p>}
                <Link to={meta.path} onClick={() => { void markRead([notification]).catch(() => {}); }} className="mt-2 inline-flex min-h-8 items-center gap-1.5 rounded text-sm font-medium text-text-light underline decoration-gray-300 underline-offset-4 hover:decoration-current dark:text-text-dark dark:decoration-gray-600">
                  {meta.linkLabel}<ArrowRight size={14} />
                </Link>
              </div>
              <Button variant="secondary" size="sm" onClick={async () => { try { await hide(notification); } catch { toast.error('Không thể ẩn thông báo. Vui lòng thử lại.'); } }} title="Ẩn với tài khoản của bạn, không xóa công việc">Ẩn</Button>
            </li>;
          })}
        </ul>}
        {!isLoading && filtered.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border-light p-4 text-xs text-text-muted-light dark:border-border-dark dark:text-text-muted-dark">
          <span>{(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} / {filtered.length} thông báo</span>
          {pageCount > 1 && <nav aria-label="Phân trang thông báo" className="flex items-center gap-2">
            <Button variant="secondary" size="sm" className="h-8 w-8 !p-0" aria-label="Trước" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}><ChevronLeft size={16} /></Button>
            {pageNumbers.map((number, index) => <Fragment key={number}>
              {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
              <button type="button" aria-label={`Trang ${number}`} aria-current={number === currentPage ? 'page' : undefined} onClick={() => setPage(number)}
                className={`h-8 min-w-8 rounded-lg px-2 text-sm ${number === currentPage ? 'bg-gray-100 font-medium text-text-light dark:bg-gray-700 dark:text-text-dark' : 'hover:bg-gray-50 dark:hover:bg-white/5'}`}>{number}</button>
            </Fragment>)}
            <Button variant="secondary" size="sm" className="h-8 w-8 !p-0" aria-label="Sau" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}><ChevronRight size={16} /></Button>
          </nav>}
        </div>}
      </section>
    </>}
  </div>;
}
