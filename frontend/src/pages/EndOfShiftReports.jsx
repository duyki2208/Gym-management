import { ChevronLeft, ChevronRight, HandCoins } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import Button from '../components/common/Button';
import FormField, { inputClassName } from '../components/common/FormField';
import { ReportMetricCell, ReportMetricStrip, ReportPageHeader } from '../components/reports/ReportPrimitives';
import ShiftReportDetail, { ReportState } from '../components/reports/ShiftReportDetail';
import { posDayLabel, posTime } from '../utils/posOrderPresentation';
import {
  canReviewShiftReports,
  defaultShiftReportView,
  hasOwnShiftReportForm,
  SHIFT_REPORT_PART_NAMES,
  SHIFT_REPORT_ROLE_LABELS,
} from '../utils/shiftReportPresentation';

const STATE_OPTIONS_BASE = [
  ['all', 'Tất cả trạng thái'],
  ['unsubmitted', 'Chưa gửi / đang nháp'],
  ['submitted', 'Đang chờ duyệt'],
  ['needs_changes', 'Cần bổ sung'],
  ['difference', 'Có chênh lệch chưa xử lý'],
  ['confirmed', 'Đã xác nhận đủ'],
];

export default function EndOfShiftReports() {
  const { user } = useAuth();
  const canReview = canReviewShiftReports(user?.role);
  const hasOwnForm = hasOwnShiftReportForm(user?.role);
  const canFilterRole = ['admin', 'manager'].includes(user?.role);
  const canReceiveHandover = ['admin', 'om', 'manager', 'accountant'].includes(user?.role);

  const [view, setView] = useState(() => defaultShiftReportView(user?.role));
  const [date, setDate] = useState('');
  const [staffRole, setStaffRole] = useState('all');
  const [stateFilter, setStateFilter] = useState('all');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState(null);

  const effectiveView = !canReview ? 'mine' : !hasOwnForm ? 'all' : view;
  const query = useQuery({
    queryKey: ['shiftReports', user?._id || user?.id, user?.activeBranch, effectiveView, date, staffRole, stateFilter, page],
    queryFn: async () => (await api.get('/shift-reports/shifts', {
      params: {
        view: effectiveView,
        date: date || undefined,
        staffRole: effectiveView === 'all' && canFilterRole && staffRole !== 'all' ? staffRole : undefined,
        state: stateFilter !== 'all' ? stateFilter : undefined,
        page,
      },
    })).data,
  });

  const totalPages = Math.max(1, Math.ceil((query.data?.total || 0) / 30));
  const pageNumbers = [...new Set([1, page - 1, page, page + 1, totalPages])]
    .filter(value => value >= 1 && value <= totalPages)
    .sort((a, b) => a - b);

  const tabs = [
    ...(hasOwnForm || !canReview ? [['mine', 'Báo cáo của tôi']] : []),
    ...(canReview ? [['all', 'Duyệt & đối chiếu']] : []),
  ];
  const stateOptions = canReceiveHandover && effectiveView === 'all'
    ? [...STATE_OPTIONS_BASE, ['handover_pending', 'Chờ tôi nhận bàn giao']]
    : STATE_OPTIONS_BASE;

  const summary = query.data?.summary;
  const hasActiveFilter = Boolean(date || staffRole !== 'all' || stateFilter !== 'all');
  const resetFilters = () => { setDate(''); setStaffRole('all'); setStateFilter('all'); setPage(1); };

  return (
    <div className="space-y-5 text-text-light dark:text-text-dark">
      <ReportPageHeader
        title="Báo cáo cuối ca"
        description="Lễ tân, Sale và PT xác nhận nguồn dữ liệu theo vai trò; quản lý duyệt riêng từng phần, không nhập lại số liệu hệ thống."
      />

      <div className="rounded-xl border border-border-light bg-surface-light p-4 dark:border-border-dark dark:bg-surface-dark space-y-4">
        {tabs.length > 1 && (
          <div role="tablist" aria-label="Phạm vi báo cáo" className="grid gap-2 sm:flex">
            {tabs.map(([value, label]) => (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={effectiveView === value}
                className={`min-h-11 rounded-lg px-4 text-sm font-semibold ${effectiveView === value ? 'bg-primary text-text-light dark:bg-emerald-950/60 dark:text-emerald-300' : 'text-text-secondary-light dark:text-text-secondary-dark'}`}
                onClick={() => { setView(value); setPage(1); }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 items-end">
          <FormField id="report-business-date" label="Ngày bắt đầu ca">
            <input
              id="report-business-date"
              type="date"
              className={inputClassName}
              value={date}
              onChange={event => { setDate(event.target.value); setPage(1); }}
            />
          </FormField>

          {effectiveView === 'all' && canFilterRole && (
            <FormField id="report-staff-role" label="Vai trò ca">
              <select
                id="report-staff-role"
                className={inputClassName}
                value={staffRole}
                onChange={event => { setStaffRole(event.target.value); setPage(1); }}
              >
                <option value="all">Tất cả vai trò</option>
                <option value="reception">Lễ tân</option>
                <option value="sale">Sale</option>
                <option value="pt">PT</option>
              </select>
            </FormField>
          )}

          <FormField id="report-state-filter" label="Trạng thái báo cáo">
            <select
              id="report-state-filter"
              className={inputClassName}
              value={stateFilter}
              onChange={event => { setStateFilter(event.target.value); setPage(1); }}
            >
              {stateOptions.map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </FormField>

          {hasActiveFilter && (
            <div>
              <Button variant="secondary" onClick={resetFilters}>Xóa bộ lọc</Button>
            </div>
          )}
        </div>
      </div>

      {summary && (
        <ReportMetricStrip columns={4}>
          <ReportMetricCell>
            <button type="button" className="w-full text-left" onClick={() => { setStateFilter('all'); setPage(1); }}>
              <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Ca đã kết thúc</p>
              <p className="mt-1 text-2xl font-bold">{summary.totalShifts}</p>
            </button>
          </ReportMetricCell>
          <ReportMetricCell>
            <button type="button" className="w-full text-left" onClick={() => { setStateFilter(stateFilter === 'submitted' ? 'all' : 'submitted'); setPage(1); }}>
              <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Đang chờ duyệt</p>
              <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">{summary.submitted}</p>
            </button>
          </ReportMetricCell>
          <ReportMetricCell>
            <button type="button" className="w-full text-left" onClick={() => { setStateFilter(stateFilter === 'difference' ? 'all' : 'difference'); setPage(1); }}>
              <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Chênh lệch chưa xử lý</p>
              <p className="mt-1 text-2xl font-bold text-red-700 dark:text-red-300">{summary.unresolvedDifference}</p>
            </button>
          </ReportMetricCell>
          <ReportMetricCell>
            {canReceiveHandover && effectiveView === 'all' ? (
              <button type="button" className="w-full text-left" onClick={() => { setStateFilter(stateFilter === 'handover_pending' ? 'all' : 'handover_pending'); setPage(1); }}>
                <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Chờ bạn nhận bàn giao</p>
                <p className="mt-1 text-2xl font-bold text-emerald-700 dark:text-emerald-300">{summary.pendingHandoverForMe}</p>
              </button>
            ) : (
              <button type="button" className="w-full text-left" onClick={() => { setStateFilter(stateFilter === 'needs_changes' ? 'all' : 'needs_changes'); setPage(1); }}>
                <p className="text-xs text-text-secondary-light dark:text-text-secondary-dark">Cần bổ sung</p>
                <p className="mt-1 text-2xl font-bold text-amber-700 dark:text-amber-300">{summary.needsChanges}</p>
              </button>
            )}
          </ReportMetricCell>
        </ReportMetricStrip>
      )}

      <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">
        Hiện ca Lễ tân, Sale và PT đã kết thúc. Báo cáo lấy ngày bắt đầu ca (UTC+7), kể cả ca qua nửa đêm. Sale/PT chỉ xác nhận dữ liệu tự tổng hợp; doanh thu thành tích không cộng lại doanh thu cơ sở. Trạng thái danh sách thuộc bản đã lưu; mở báo cáo để kiểm tra nguồn mới nhất.
      </p>

      {query.isPending && <p role="status">Đang tải danh sách ca…</p>}
      {query.isError && (
        <div role="alert" className="space-y-3">
          <p>{query.error.response?.data?.message || 'Không thể tải báo cáo.'}</p>
          <Button variant="secondary" onClick={() => query.refetch()}>Thử lại</Button>
        </div>
      )}

      {query.data && (
        <>
          <div className="space-y-3">
            {query.data.shifts.map(shift => (
              <article key={shift._id} className="rounded-xl border border-border-light bg-surface-light p-4 dark:border-border-dark dark:bg-surface-dark">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">
                        {shift.staffName} · {SHIFT_REPORT_ROLE_LABELS[shift.staffRole] || shift.staffRole}{shift.counterName ? ` · ${shift.counterName}` : ''}
                      </h2>
                      {shift.pendingHandoverForMe && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <HandCoins size={14} aria-hidden="true" />
                          Chờ bạn nhận bàn giao
                        </span>
                      )}
                      {!shift.pendingHandoverForMe && shift.handoverPending && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
                          Chờ nhận bàn giao
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-text-secondary-light dark:text-text-secondary-dark">
                      Ngày {posDayLabel(shift.businessDate)} · {posTime(shift.openedAt)} → {posTime(shift.closedAt)} · CA{shift._id.slice(-6).toUpperCase()} · {shift.reportVersion ? `Bản ${shift.reportVersion}` : 'Chưa lập báo cáo'}
                    </p>
                  </div>
                  <Button variant="secondary" onClick={() => setSelected(shift._id)}>
                    {effectiveView === 'mine' ? 'Mở báo cáo' : 'Xem & đối chiếu'}
                  </Button>
                </div>
                <div className="mt-4 grid gap-3 md:grid-cols-3">
                  {Object.entries(shift.sections).map(([part, state]) => (
                    <div key={part} className="space-y-2">
                      <h3 className="text-sm font-semibold">{SHIFT_REPORT_PART_NAMES[part]}</h3>
                      <ReportState state={state} />
                    </div>
                  ))}
                </div>
              </article>
            ))}

            {!query.data.shifts.length && (
              <div className="rounded-xl border border-border-light p-6 text-sm space-y-2 dark:border-border-dark">
                <p>
                  {hasActiveFilter
                    ? 'Không có ca nào khớp bộ lọc đang chọn.'
                    : 'Chưa có ca Lễ tân, Sale hoặc PT đã kết thúc trong phạm vi này. Mở/kết ca tại trang Bán hàng, sau đó quay lại lập báo cáo.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  {hasActiveFilter && <Button variant="secondary" size="sm" onClick={resetFilters}>Xóa bộ lọc</Button>}
                  <Link to="/products/pos" className="inline-flex items-center rounded-lg border border-border-light px-3 py-1.5 text-xs font-semibold hover:bg-gray-100 dark:border-border-dark dark:hover:bg-gray-800">
                    Đi tới Bán hàng → Ca vận hành
                  </Link>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <span>{query.data.total} ca · Trang {page}/{totalPages}</span>
            <nav aria-label="Phân trang báo cáo" className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" aria-label="Trang trước" disabled={page === 1} onClick={() => setPage(page - 1)}>
                <ChevronLeft size={16} aria-hidden="true" />
              </Button>
              {pageNumbers.map((number, index) => (
                <span className="inline-flex items-center gap-2" key={number}>
                  {index > 0 && number - pageNumbers[index - 1] > 1 && <span aria-hidden="true">…</span>}
                  <Button
                    variant={number === page ? 'primary' : 'secondary'}
                    aria-label={`Trang ${number}`}
                    aria-current={number === page ? 'page' : undefined}
                    onClick={() => setPage(number)}
                  >
                    {number}
                  </Button>
                </span>
              ))}
              <Button variant="secondary" aria-label="Trang sau" disabled={page >= totalPages} onClick={() => setPage(page + 1)}>
                <ChevronRight size={16} aria-hidden="true" />
              </Button>
            </nav>
          </div>
        </>
      )}

      {selected && <ShiftReportDetail key={`${user?.activeBranch}:${selected}`} shiftId={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}
