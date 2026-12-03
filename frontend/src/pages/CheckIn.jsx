import React, { useState, useEffect, useCallback } from "react";
import toast from "react-hot-toast";
import { checkInService } from "../services/customerService";
import { LogIn, ScanFace, Search } from "lucide-react";
import AutoCheckIn from "../components/customer/AutoCheckIn";
import CheckInSuccessPopup from "../components/customer/CheckInSuccessPopup";
import { useAuth } from '../context/AuthContext';
import BaseModal from '../components/common/BaseModal';
import Button from '../components/common/Button';
import { getCustomerStatus } from "../utils/dateUtils";
import PageHeader from "../components/common/PageHeader";

const CheckIn = () => {
  const [customers, setCustomers] = useState([]);
  const [searchTerm, setSearchTerm] = useState("");
  const [loading, setLoading] = useState(true);
  const [checkingIn, setCheckingIn] = useState(null);
  const [successCheckins, setSuccessCheckins] = useState([]);
  const { hasPermission: can } = useAuth();
  const [ptCustomer, setPtCustomer] = useState(null);
  const [trainers, setTrainers] = useState([]);
  const [ptId, setPtId] = useState('');
  const [ptError, setPtError] = useState('');
  const [loadingPT, setLoadingPT] = useState(false);
  const closeResult = useCallback(() => setSuccessCheckins([]), []);
  const [useAutoScan, setUseAutoScan] = useState(false);

  useEffect(() => {
    fetchCustomers();
  }, []);

  const fetchCustomers = async (search = "") => {
    setLoading(true);
    try {
      // Dùng endpoint chuyên dụng: KHÔNG có faceDescriptor, có phân trang
      const result = await checkInService.getCheckInList({ search, limit: 100 });
      setCustomers(result.customers || []);
    } catch (err) {
      console.error("Lỗi tải khách hàng:", err);
      setCustomers([]);
    } finally {
      setLoading(false);
    }
  };


  const handleCheckIn = async (customer, isAlreadyCheckedIn = false) => {
    if (!customer || !customer._id) {
      toast.error("Thông tin khách hàng không hợp lệ.");
      return;
    }

    if (isAlreadyCheckedIn) {
      setSuccessCheckins([{ id: Date.now().toString(), data: customer }]);
      return;
    }

    setCheckingIn(customer._id);

    try {
      const result = await checkInService.create({ customerId: customer.customerId || customer._id });
      setSuccessCheckins([{ id: Date.now().toString(), data: result.member }]);
    } catch (error) {
      toast.error(error.response?.data?.message || 'Không thể check-in. Vui lòng thử lại.');
    } finally {
      setCheckingIn(null);
    }
  };


  const preparePT = async (customer) => {
    setPtCustomer(customer);
    closeResult();
    setPtId(customer.trainer?._id || '');
    setPtError('');
    setLoadingPT(true);
    try {
      const list = await checkInService.getTrainers();
      setTrainers(list.filter(staff => ['pt', 'pm'].includes(staff.role) && staff.isActive !== false));
    } catch { setPtError('Không thể tải danh sách PT. Vui lòng thử lại.'); }
    finally { setLoadingPT(false); }
  };
  const confirmPT = async () => {
    if (!ptId) { setPtError('Vui lòng chọn PT đang hướng dẫn khách.'); return; }
    setCheckingIn(ptCustomer._id);
    try {
      const result = await checkInService.create({ customerId: ptCustomer._id, ptId });
      setPtCustomer(null);
      setSuccessCheckins([{ id: Date.now().toString(), data: result.member }]);
    } catch (error) { setPtError(error.response?.data?.message || 'Không thể xác nhận. Vui lòng thử lại.'); }
    finally { setCheckingIn(null); }
  };

  if (loading) {
    return <div className="p-10 text-center">Đang tải dữ liệu...</div>;
  }

  const filteredCustomers = customers.filter(
    (c) =>
      c &&
      c.name &&
      typeof c.name === "string" &&
      [c.name, c.phone, c.code].some(value => (value || "").toLowerCase().includes(searchTerm.toLowerCase()))
  );

  return (
    <div className="flex flex-col gap-5 font-display">
      <PageHeader
        meta="Vận hành"
        title="Check-in hội viên"
        description="Tìm hội viên để check-in thủ công hoặc chuyển sang chế độ nhận diện khuôn mặt."
        icon={LogIn}
      />

      <section className="overflow-hidden rounded-lg border border-border-light bg-surface-light dark:border-border-dark dark:bg-surface-dark">
      <div className="flex flex-col gap-3 border-b border-border-light p-4 dark:border-border-dark sm:flex-row sm:items-center">
        <div className="relative flex-1 max-w-2xl">
          <Search size={17} className="absolute left-3 top-3 text-text-muted-light dark:text-text-muted-dark" />
          <input
            id="checkInSearchInput"
            name="checkInSearch"
            type="text"
            aria-label="Tìm kiếm hội viên để check in theo tên hoặc số điện thoại"
            className="h-10 w-full rounded-lg border border-border-light bg-background-light pl-10 pr-4 text-sm text-text-light outline-none transition-colors placeholder:text-text-muted-light focus:border-primary focus:ring-2 focus:ring-primary/30 dark:border-border-dark dark:bg-background-dark dark:text-text-dark dark:placeholder:text-text-muted-dark"
            placeholder="Tìm theo tên, số điện thoại..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            autoFocus
          />
        </div>

        <span className="text-xs text-text-muted-light dark:text-text-muted-dark sm:ml-auto">{filteredCustomers.length} hội viên</span>

        <button
          onClick={() => setUseAutoScan(!useAutoScan)}
          className={`flex h-10 shrink-0 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors ${
            useAutoScan
              ? 'bg-red-500 text-white hover:bg-red-600'
              : 'bg-primary text-text-light hover:opacity-90'
          }`}
        >
          <ScanFace size={18} />
          {useAutoScan ? 'Dừng FaceID' : 'Nhận diện FaceID'}
        </button>
      </div>

      {/* Popup stack — hiện khi check-in thành công */}
      <div>
        {successCheckins.map((checkin) => (
          <CheckInSuccessPopup
            key={checkin.id}
            customer={checkin.data}
            onClose={closeResult}
            canConfirmPT={can('workout.deduct')}
            onConfirmPT={() => preparePT(checkin.data)}
          />
        ))}
      </div>

      {ptCustomer && <BaseModal title="Xác nhận khách tập 1:1" subtitle={ptCustomer.name} onClose={() => { if (!checkingIn) setPtCustomer(null); }}
        footer={<Button onClick={confirmPT} disabled={!ptId || loadingPT} loading={Boolean(checkingIn)}>Xác nhận vào tập với PT</Button>}>
        <p className="text-sm text-text-muted-light dark:text-text-muted-dark">Chỉ xác nhận khi PT có mặt hướng dẫn khách. Thao tác này không trừ buổi; xác nhận buổi tập tại hồ sơ khách hàng.</p>
        <label className="block text-sm font-medium text-text-light dark:text-text-dark" htmlFor="entry-pt">PT hướng dẫn</label>
        <select id="entry-pt" value={ptId} onChange={event => setPtId(event.target.value)} disabled={loadingPT || Boolean(checkingIn)} className="h-10 w-full rounded-lg border border-border-light bg-surface-light px-3 text-sm text-text-light dark:border-border-dark dark:bg-surface-dark dark:text-text-dark">
          <option value="">{loadingPT ? 'Đang tải PT...' : 'Chọn PT đang hướng dẫn'}</option>
          {trainers.map(pt => <option key={pt._id} value={pt._id}>{pt.fullName || pt.username}</option>)}
        </select>
        {ptError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{ptError}</p>}
      </BaseModal>}
      {/* Content: FaceID mode hoặc Table mode */}
      {useAutoScan ? (
        <AutoCheckIn
          customers={customers}
          onCheckIn={handleCheckIn}
          isCheckingIn={checkingIn !== null || successCheckins.length > 0 || Boolean(ptCustomer)}
        />
      ) : (
        <div className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="app-table-header border-b border-border-light bg-background-light text-xs font-medium text-text-muted-light dark:border-border-dark dark:bg-background-dark dark:text-text-muted-dark">
                <tr>
                  <th className="p-4">Hội viên</th>
                  <th className="p-4">Số điện thoại</th>
                  <th className="p-4">Gói tập</th>
                  <th className="p-4">Trạng thái</th>
                  {can('checkin.use') && <th className="p-4 text-right">Thao tác</th>}
                </tr>
              </thead>
              <tbody>
                {filteredCustomers.length > 0 ? (
                  filteredCustomers.map((c) => {
                    const status = getCustomerStatus(c.startDate, c.endDate, c.activePackage?.status || c.status);
                    const isCheckingIn = checkingIn === c._id;
                    return (
                      <tr key={c._id || c.id} className="border-t border-border-light dark:border-border-dark hover:bg-background-light/50 dark:hover:bg-background-dark/50 transition-colors">
                        <td className="p-4 text-sm font-medium text-text-light dark:text-text-dark">{c.name || 'N/A'}</td>
                        <td className="p-4 text-sm text-text-light dark:text-text-dark">{c.phone || 'N/A'}</td>
                        <td className="p-4 text-sm text-text-light dark:text-text-dark"><p>{c.packageType || 'N/A'}</p><p className="mt-1 text-xs text-text-muted-light dark:text-text-muted-dark">{c.access?.daysLeft ?? 0} ngày còn lại{c.access?.ptOnly ? ` · ${c.remainingSessions} buổi PT` : ''}</p></td>
                        <td className="p-4">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${status.color}`}>
                            {status.label}
                          </span>
                        </td>
                        {can('checkin.use') && (
                          <td className="p-4 text-right">
                            <button
                              onClick={() => handleCheckIn(c)}
                              disabled={isCheckingIn || successCheckins.length > 0}
                              className={`ml-auto flex items-center gap-2 rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                                isCheckingIn
                                  ? 'bg-blue-300 text-blue-700 cursor-wait'
                                  : 'bg-green-600 text-white hover:bg-green-700'
                              }`}
                            >
                              {isCheckingIn ? (
                                <><div className="w-4 h-4 border-2 border-blue-700 border-t-transparent rounded-full animate-spin" />Đang xử lý...</>
                              ) : (
                                <><LogIn size={18} />Check-in</>
                              )}
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="5" className="p-6 text-center text-gray-500">
                      {searchTerm ? 'Không tìm thấy khách hàng nào.' : 'Chưa có khách hàng nào.'}
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
      </section>
    </div>
  );
};

export default CheckIn;

