import { useEffect, useRef, useState } from 'react';
import { User, CheckCircle, AlertTriangle } from 'lucide-react';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import { getCustomerStatus } from '../../utils/dateUtils';

const CheckInSuccessPopup = ({ customer, onClose, onConfirmPT, canConfirmPT, confirming }) => {
  const access = customer.access || {};
  const allowed = access.allowed === true;
  const needsPT = access.reason === 'pt_confirmation_required';
  const duration = allowed ? 5 : 10;
  const [seconds, setSeconds] = useState(duration);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; }, [onClose]);
  const closeButtonRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    closeButtonRef.current?.focus();
    const timeout = setTimeout(() => closeRef.current(), duration * 1000);
    const interval = setInterval(() => setSeconds(value => Math.max(0, value - 1)), 1000);
    return () => { clearTimeout(timeout); clearInterval(interval); previous?.focus(); };
  }, [duration]);
  const formatDate = value => value ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
  const staff = customer.assignedStaff;
  const status = getCustomerStatus(customer.startDate, customer.endDate, customer.activePackage?.status || customer.status);
  const simpleFailure = ['expired', 'frozen'].includes(access.reason);
  const fields = [
    ['Gói đang dùng', customer.packageType],
    ['Thời gian check-in', customer.checkInTime ? new Date(customer.checkInTime).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—'],
    ['Ngày hết hạn', formatDate(customer.endDate)],
    ['Thời hạn còn lại', `${access.daysLeft ?? 0} ngày`],
    ['Nhân viên phụ trách', staff?.fullName || staff?.username || 'Chưa phân công'],
    ...(access.ptOnly || access.ptWarning ? [['Số buổi PT còn lại', `${customer.remainingSessions ?? 0} buổi`]] : []),
    ...(access.ptOnly ? [['PT hướng dẫn', customer.trainer?.fullName || customer.trainer?.username || 'Chưa phân công']] : []),
  ];
  return (
    <BaseModal wrapHeader title={allowed ? 'Check-in thành công' : 'Check-in không thành công'}
      icon={allowed ? <CheckCircle size={22} /> : <AlertTriangle size={22} />}
      headerClassName={allowed ? 'bg-emerald-700' : 'bg-red-700'}
      maxWidth="max-w-3xl" onClose={onClose}
      footer={<><span className="mr-auto self-center text-xs text-text-muted-light dark:text-text-muted-dark">Tự đóng sau {seconds}s · Esc để đóng</span><Button variant="secondary" onClick={onClose} ref={closeButtonRef}>Đóng</Button></>}>
      <div role="status" aria-live="polite" className="grid grid-cols-[96px_minmax(0,1fr)] items-start gap-4 text-left sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-7">
        <div className="space-y-3">
          <div className="flex aspect-[4/5] w-full items-center justify-center overflow-hidden rounded-xl border border-border-light bg-background-light dark:border-border-dark dark:bg-background-dark">
            {(customer.avatarUrl || (customer.avatar && customer.avatar !== '👤')) ? <img src={customer.avatarUrl || customer.avatar} alt={`Ảnh khuôn mặt ${customer.name}`} className="h-full w-full object-cover" /> : <User className="h-12 w-12 text-text-muted-light dark:text-text-muted-dark sm:h-20 sm:w-20" />}
          </div>
          <span className={`inline-flex rounded-lg border px-2 py-1 text-xs font-medium ${status.color}`}>{status.label}</span>
        </div>
        <div className="min-w-0">
          <h2 className="break-words text-xl font-semibold text-text-light dark:text-text-dark sm:text-2xl">{customer.name}</h2>
          <p className="mt-1 text-sm text-text-muted-light dark:text-text-muted-dark">{customer.code}</p>
          <dl className="mt-5 space-y-4 text-sm">
            {fields.map(([label, value]) => <div key={label} className="grid gap-1 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4"><dt className="text-text-muted-light dark:text-text-muted-dark">{label}</dt><dd className="break-words font-medium text-text-light dark:text-text-dark">{value || '—'}</dd></div>)}
          </dl>
        </div>
      </div>
      {!simpleFailure && access.message && <div className={`rounded-lg border p-3 text-sm ${allowed ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'border-red-200 bg-red-50 text-red-800 dark:border-red-800 dark:bg-red-950 dark:text-red-200'}`}>
        <p>{access.message}</p>
        {access.ptWarning && <p className="mt-2 font-medium">{access.ptWarning}</p>}
      </div>}
      {needsPT && canConfirmPT && <Button onClick={onConfirmPT} loading={confirming}>Xác nhận khách đến tập 1:1 với PT</Button>}
      {needsPT && !canConfirmPT && <p className="text-sm text-text-muted-light dark:text-text-muted-dark">Cần nhân viên có quyền xác nhận buổi PT xử lý.</p>}
    </BaseModal>
  );
};
export default CheckInSuccessPopup;
