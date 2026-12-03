import TeamTasksModal from "../components/dashboard/TeamTasksModal";
import React, { useState, useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  Users,
  Activity,
  DollarSign,
  Clock,
  LogIn,
  LogOut,
  Loader2,
  ClipboardList,
  Plus,
  Trash2,
  X,
  CheckCircle2,
  AlertCircle,
  Dumbbell,
  TrendingUp,
  Sparkles,
  Coins,
  Trophy,
} from "lucide-react";
import { customerService } from "../services/customerService";
import { useQuery } from '@tanstack/react-query';
import BaseStatCard from "../components/common/StatCard";
import { getIconColor, getIconTone } from "../utils/iconTone";
import { useAuth } from '../context/AuthContext';
import { vietnamDateKey } from '../utils/dashboardInteractions';
import { LongAbsentDetailModal, PackageRevenueDetailModal, ActivitiesDetailModal } from '../components/dashboard/DashboardDetailModals';
import RoleDashboardView from "../components/dashboard/RoleDashboardView";

const DASHBOARD_CARD_CLASS = "dashboard-card-dark !bg-surface-light dark:!bg-surface-dark";

const StatCard = ({ className = "", ...props }) => (
  <BaseStatCard {...props} className={`${DASHBOARD_CARD_CLASS} ${className}`} />
);

const Dashboard = () => {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  // State quản lý Modals
  const [showRevenueModal, setShowRevenueModal] = useState(false);
  const [showNewCustomersModal, setShowNewCustomersModal] = useState(false);
  const [showTasksModal, setShowTasksModal] = useState(false);
  const [showLongAbsent, setShowLongAbsent] = useState(false);
  const [showPackageRevenue, setShowPackageRevenue] = useState(false);
  const [activityDetail, setActivityDetail] = useState(null);

  useEffect(() => {
    if (searchParams.get("openTasks") === "true") {
      setShowTasksModal(true);
      // Xóa param ra khỏi url để tránh bị mở lại khi reload trang
      const newParams = new URLSearchParams(searchParams);
      newParams.delete("openTasks");
      setSearchParams(newParams);
    }
  }, [searchParams, setSearchParams]);

  // Sử dụng React Query để tự động tải và polling dữ liệu
  const { data: dashboardData, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['dashboardStats', user?._id || user?.id, user?.activeBranch, user?.role, user?.permissions],
    queryFn: async () => {
      const response = await customerService.getDashboardStats();
      if (!response || !response.success) {
        throw new Error(response?.message || "Không thể tải dữ liệu thống kê");
      }
      return response.data;
    },
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-100px)] w-full">
        <Loader2 className="animate-spin text-primary" size={48} />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex items-center justify-center h-[calc(100vh-100px)] w-full text-red-500 font-bold">
        <p>Lỗi tải dữ liệu: {error.message}</p>
      </div>
    );
  }

  const stats = {
    contractAttention: dashboardData?.contractAttention || [],
    stockAttention: dashboardData?.stockAttention || [],
    overdueTasksCount: dashboardData?.overdueTasksCount || 0,
    revenue: dashboardData?.revenue || 0,
    todayRevenue: dashboardData?.todayRevenue || 0,
    targetRevenue: dashboardData?.targetRevenue || 100000000,
    revenuePercentage: dashboardData?.revenuePercentage || 0,
    newCustomersThisMonth: dashboardData?.newCustomersThisMonth || 0,
    newCustomersList: dashboardData?.newCustomersList || [],
    activeMembers: dashboardData?.activeMembers || 0,
    newContractsThisMonth: dashboardData?.newContractsThisMonth || 0,
    renewContractsThisMonth: dashboardData?.renewContractsThisMonth || 0,
    expiringContracts7Days: dashboardData?.expiringContracts7Days || 0,
    paymentAttentionCount: dashboardData?.paymentAttentionCount || 0,
    paymentAttentionValue: dashboardData?.paymentAttentionValue || 0,
    longAbsentMembers: dashboardData?.longAbsentMembers || [],
    longAbsentCount: dashboardData?.longAbsentCount || 0,
    revenueByPackage: dashboardData?.revenueByPackage || [],
    todayCheckIns: dashboardData?.todayCheckIns || 0,
    yesterdayCheckIns: dashboardData?.yesterdayCheckIns || 0,
    checkInChange: dashboardData?.checkInChange || 0,
    weeklyRevenue: dashboardData?.weeklyRevenue || [],
    kpiTrends: dashboardData?.kpiTrends || {},
    pendingTasksCount: dashboardData?.pendingTasksCount || 0,
    upcomingTask: dashboardData?.upcomingTask || null,
  };

  const peakHours = dashboardData?.peakHours || [];
  
  const activities = (dashboardData?.recentActivities || []).map((act) => {
    const parsedTime = act.time ? new Date(act.time) : null;
    const hasValidDate = parsedTime && !Number.isNaN(parsedTime.getTime());
    const displayTime = hasValidDate
      ? (act.type === "sale"
          ? parsedTime.toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
          : parsedTime.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Ho_Chi_Minh" }))
      : act.time || "--:--";

    return {
      ...act,
      id: act.id || act._id,
      occurredAt: act.time,
      customerName: act.customerName,
      time: displayTime,
      type: act.type || "in",
      note: act.note || "",
    };
  });

  // Định dạng chuỗi so sánh lượt check-in với ngày hôm qua theo yêu cầu
  const checkInChangeText = stats.checkInChange > 0
    ? `+${stats.checkInChange} so với ngày hôm qua`
    : stats.checkInChange < 0
      ? `${stats.checkInChange} so với ngày hôm qua`
      : "Bằng với ngày hôm qua";

  const handleCardClick = (cardType) => {
    if (cardType === "revenue") {
      setShowRevenueModal(true);
    } else if (cardType === "newCustomers") {
      setShowNewCustomersModal(true);
    } else if (cardType === "checkIn") {
      navigate('/history?filter=today');
    } else if (cardType === "tasks") {
      setShowTasksModal(true);
    }
  };

  // Dashboard theo vai trò. Khối giao diện cũ bên dưới được giữ làm fallback.
  if (dashboardData) {
    return (
      <>
        <RoleDashboardView
          dashboardData={dashboardData}
          stats={stats}
          activities={activities}
          peakHours={peakHours}
          onOpenTasks={() => handleCardClick("tasks")}
          onOpenRevenue={() => handleCardClick("revenue")}
          onOpenCustomers={() => handleCardClick("newCustomers")}
          onOpenCheckIns={() => handleCardClick("checkIn")}
          onOpenWorkouts={() => navigate("/reports/pt-sessions")}
          onTasksChanged={refetch}
          onOpenLongAbsent={() => setShowLongAbsent(true)}
          onOpenPackageRevenue={() => setShowPackageRevenue(true)}
          onOpenActivities={activity => setActivityDetail({ selected: activity || null })}
        />

        {showLongAbsent && <LongAbsentDetailModal onClose={() => setShowLongAbsent(false)} />}
        {showPackageRevenue && <PackageRevenueDetailModal data={stats.revenueByPackage} onClose={() => setShowPackageRevenue(false)} />}
        {activityDetail && <ActivitiesDetailModal activities={activities} selected={activityDetail.selected} onClose={() => setActivityDetail(null)} />}
        {showRevenueModal && (
          <RevenueDetailModal stats={stats} onClose={() => setShowRevenueModal(false)} />
        )}

        {showNewCustomersModal && (
          <NewCustomersModal stats={stats} onClose={() => setShowNewCustomersModal(false)} />
        )}

        {showTasksModal && (
          <TeamTasksModal
            onClose={() => {
              setShowTasksModal(false);
              refetch();
            }}
          />
        )}
      </>
    );
  }

  if (dashboardData?.isPT) {
    const ptStats = dashboardData.ptStats;
    const ptRemaining = ptStats.target - ptStats.achieved;

    return (
      <div className="flex flex-col gap-6">
        {/* Tầng 1: KPI Cards cho PT */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Buổi dạy tháng này"
            value={`${ptStats.achieved} / ${ptStats.target}`}
            change={`Đạt ${ptStats.percentage}% chỉ tiêu`}
            type={ptStats.percentage >= 100 ? "positive" : "warning"}
            icon={Dumbbell}
            colorClass="text-blue-600 bg-blue-100 dark:bg-blue-900/30 border-blue-200/50 hover:bg-blue-50/50"
          />
          <StatCard
            label="Khách đang phụ trách"
            value={ptStats.activeClients}
            change="Hội viên đang hoạt động"
            type="positive"
            icon={Users}
            colorClass="text-green-600 bg-green-100 dark:bg-green-900/30 border-green-200/50 hover:bg-green-50/50"
          />
          <StatCard
            label="Khách mới tháng này"
            value={ptStats.newClients}
            change="Mới nhận trong tháng"
            type="positive"
            icon={TrendingUp}
            colorClass="text-purple-600 bg-purple-100 dark:bg-purple-900/30 border-purple-200/50 hover:bg-purple-50/50"
          />
          <StatCard
            label="Ghi chú ca trực"
            value={
              stats.upcomingTask
                ? `Lúc ${stats.upcomingTask.timeSlot}`
                : stats.pendingTasksCount > 0
                  ? `${stats.pendingTasksCount} việc`
                  : "Hoàn thành"
            }
            change={
              stats.upcomingTask
                ? `Cần làm: ${stats.upcomingTask.task}`
                : stats.pendingTasksCount > 0
                  ? "Việc chưa làm hôm nay"
                  : "Đã làm hết việc hôm nay"
            }
            type={stats.upcomingTask ? "negative" : stats.pendingTasksCount > 0 ? "warning" : "positive"}
            icon={ClipboardList}
            colorClass={
              stats.upcomingTask
                ? "text-red-600 bg-red-100 dark:bg-red-900/30 border-red-200/50 hover:bg-red-50/50 animate-pulse font-semibold"
                : "text-orange-600 bg-orange-100 dark:bg-orange-900/30 border-orange-200/50 hover:bg-orange-50/50"
            }
            onClick={() => handleCardClick("tasks")}
          />
        </div>

        {/* Tầng 2: Buổi dạy gần đây & KPI Details */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="dashboard-card-dark lg:col-span-2 p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm">
            <h3 className="text-lg font-semibold text-text-light dark:text-text-dark mb-4">
              Lịch sử các buổi dạy gần đây
            </h3>
            <div className="space-y-4">
              {activities.length > 0 ? (
                activities.map((act) => (
                  <div key={act.id} className="flex items-center gap-4 p-3 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors border-b border-gray-50 dark:border-gray-800 last:border-0">
                    <div className={`flex items-center justify-center size-10 rounded-full shrink-0 ${getIconTone(Dumbbell)}`}>
                      <Dumbbell size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-text-light dark:text-text-dark truncate">
                        {act.customerName}
                      </p>
                      <p className="text-xs text-gray-400">
                        {act.note || "Dạy buổi tập"} • Lúc {act.time}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-text-muted-light text-sm text-center py-4">Chưa dạy buổi nào trong hôm nay.</p>
              )}
            </div>
          </div>

          <div className="dashboard-card-dark p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm flex flex-col gap-6">
            <h3 className="text-lg font-semibold text-text-light dark:text-text-dark">
              Tiến trình & Cảnh báo chỉ tiêu
            </h3>
            
            <div className="space-y-2">
              <div className="flex justify-between text-sm font-medium">
                <span className="text-gray-500">Chỉ tiêu buổi dạy</span>
                <span className="font-bold">{ptStats.achieved} / {ptStats.target} buổi ({ptStats.percentage}%)</span>
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 h-3 rounded-full overflow-hidden">
                <div className="bg-blue-600 h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, ptStats.percentage)}%` }}></div>
              </div>
            </div>

            <div className="p-4 bg-blue-50/50 dark:bg-blue-900/10 rounded-xl border border-blue-100 dark:border-blue-900/30 text-sm">
              <p className="font-bold text-blue-700 dark:text-blue-400 mb-1 flex items-center gap-1">
                <Sparkles size={16} /> Tỷ lệ giữ chân khách
              </p>
              <p className="text-gray-600 dark:text-gray-300">Tỷ lệ giữ chân khách hàng hiện tại của bạn đạt: <strong className="text-blue-600 font-bold">{ptStats.retentionRate}%</strong></p>
            </div>

            <div className={`p-4 rounded-xl border text-sm ${ptRemaining <= 0 ? 'bg-green-50/50 border-green-100 text-green-700' : 'bg-yellow-50/50 border-yellow-100 text-yellow-700'}`}>
              <p className="font-bold mb-1">Cảnh báo KPI</p>
              {ptRemaining <= 0 ? (
                <p>Chúc mừng! Bạn đã hoàn thành chỉ tiêu dạy học của tháng này! 🎉</p>
              ) : (
                <p>Còn <strong className="font-bold">{dashboardData.daysLeft} ngày</strong> trong tháng này. Bạn cần dạy thêm <strong className="font-bold">{ptRemaining} buổi</strong> nữa để đạt mục tiêu.</p>
              )}
            </div>
          </div>
        </div>

        {/* Modal công việc ca trực */}
        {showTasksModal && (
          <TeamTasksModal 
            onClose={() => {
              setShowTasksModal(false);
              refetch(); // Tải lại số lượng tasks trên Card Dashboard
            }}
          />
        )}
      </div>
    );
  }

  if (dashboardData?.isSale) {
    const saleStats = dashboardData.saleStats;
    const revRemaining = saleStats.revenue.target - saleStats.revenue.achieved;

    return (
      <div className="flex flex-col gap-6">
        {/* Tầng 1: KPI Cards cho Sale */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard
            label="Doanh số chốt tháng này"
            value={`${saleStats.revenue.achieved.toLocaleString("vi-VN")} đ`}
            change={`Đạt ${saleStats.revenue.percentage}% chỉ tiêu`}
            type={saleStats.revenue.percentage >= 100 ? "positive" : "warning"}
            icon={DollarSign}
            colorClass="text-emerald-600 bg-emerald-100 dark:bg-emerald-900/30 border-emerald-200/50 hover:bg-emerald-50/50"
          />
          <StatCard
            label="Hợp đồng mới tháng này"
            value={`${saleStats.newContracts.achieved} / ${saleStats.newContracts.target}`}
            change={`Đạt ${saleStats.newContracts.percentage}% mục tiêu`}
            type={saleStats.newContracts.percentage >= 100 ? "positive" : "warning"}
            icon={Users}
            colorClass="text-blue-600 bg-blue-100 dark:bg-blue-900/30 border-blue-200/50 hover:bg-blue-50/50"
          />
          <StatCard
            label="Gói gia hạn tháng này"
            value={`${saleStats.renewContracts.achieved} / ${saleStats.renewContracts.target}`}
            change={`Đạt ${saleStats.renewContracts.percentage}% mục tiêu`}
            type={saleStats.renewContracts.percentage >= 100 ? "positive" : "warning"}
            icon={Activity}
            colorClass="text-purple-600 bg-purple-100 dark:bg-purple-900/30 border-purple-200/50 hover:bg-purple-50/50"
          />
          <StatCard
            label="Ghi chú ca trực"
            value={
              stats.upcomingTask
                ? `Lúc ${stats.upcomingTask.timeSlot}`
                : stats.pendingTasksCount > 0
                  ? `${stats.pendingTasksCount} việc`
                  : "Hoàn thành"
            }
            change={
              stats.upcomingTask
                ? `Cần làm: ${stats.upcomingTask.task}`
                : stats.pendingTasksCount > 0
                  ? "Việc chưa làm hôm nay"
                  : "Đã làm hết việc hôm nay"
            }
            type={stats.upcomingTask ? "negative" : stats.pendingTasksCount > 0 ? "warning" : "positive"}
            icon={ClipboardList}
            colorClass={
              stats.upcomingTask
                ? "text-red-600 bg-red-100 dark:bg-red-900/30 border-red-200/50 hover:bg-red-50/50 animate-pulse font-semibold"
                : "text-orange-600 bg-orange-100 dark:bg-orange-900/30 border-orange-200/50 hover:bg-orange-50/50"
            }
            onClick={() => handleCardClick("tasks")}
          />
        </div>

        {/* Tầng 2: Hợp đồng gần đây & KPI Details */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="dashboard-card-dark lg:col-span-2 p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm">
            <h3 className="text-lg font-semibold text-text-light dark:text-text-dark mb-4">
              Lịch sử chốt hợp đồng gần đây
            </h3>
            <div className="space-y-4">
              {activities.length > 0 ? (
                activities.map((act) => (
                  <div key={act.id} className="flex items-center gap-4 p-3 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors border-b border-gray-50 dark:border-gray-800 last:border-0">
                    <div className="flex items-center justify-center size-10 rounded-full shrink-0 bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
                      <Coins size={18} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-bold text-text-light dark:text-text-dark truncate">
                        {act.customerName}
                      </p>
                      <p className="text-xs text-subtle-light dark:text-subtle-dark">
                        {act.note} • Lúc {act.time}
                      </p>
                    </div>
                  </div>
                ))
              ) : (
                <p className="text-subtle-light dark:text-subtle-dark text-sm text-center py-4">Chưa chốt hợp đồng nào hôm nay.</p>
              )}
            </div>
          </div>

          <div className="dashboard-card-dark p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm flex flex-col gap-6">
            <h3 className="text-lg font-semibold text-text-light dark:text-text-dark">
              Tiến trình KPI & Doanh số
            </h3>
            
            <div className="space-y-2">
              <div className="flex justify-between text-sm font-medium">
                <span className="text-gray-500">Chỉ tiêu doanh số</span>
                <span className="font-bold">{saleStats.revenue.achieved.toLocaleString()} / {saleStats.revenue.target.toLocaleString()} đ ({saleStats.revenue.percentage}%)</span>
              </div>
              <div className="w-full bg-gray-200 dark:bg-gray-700 h-3 rounded-full overflow-hidden">
                <div className="bg-emerald-600 h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, saleStats.revenue.percentage)}%` }}></div>
              </div>
            </div>

            <div className="p-4 bg-emerald-50/50 dark:bg-emerald-900/10 rounded-xl border border-emerald-100 dark:border-emerald-900/30 text-sm flex items-center gap-3">
              <div className="p-2 bg-emerald-100 dark:bg-emerald-800 rounded-lg text-emerald-700 dark:text-emerald-300">
                <Trophy size={20} />
              </div>
              <div>
                <p className="font-bold text-emerald-800 dark:text-emerald-400">Động lực chốt Sale</p>
                <p className="text-xs text-gray-600 dark:text-gray-300">Mỗi hợp đồng mới chốt được tính hoa hồng trực tiếp theo % cấu hình.</p>
              </div>
            </div>

            <div className={`p-4 rounded-xl border text-sm ${revRemaining <= 0 ? 'bg-green-50/50 border-green-100 text-green-700' : 'bg-yellow-50/50 border-yellow-100 text-yellow-700'}`}>
              <p className="font-bold mb-1">Cảnh báo KPI</p>
              {revRemaining <= 0 ? (
                <p>Chúc mừng! Bạn đã hoàn thành chỉ tiêu doanh số của tháng này! 🎉</p>
              ) : (
                <p>Còn <strong className="font-bold">{dashboardData.daysLeft} ngày</strong>. Bạn cần chốt thêm <strong className="font-bold">{revRemaining.toLocaleString()} đ</strong> để đạt target.</p>
              )}
            </div>
          </div>
        </div>

        {/* Modal công việc ca trực */}
        {showTasksModal && (
          <TeamTasksModal 
            onClose={() => {
              setShowTasksModal(false);
              refetch(); // Tải lại số lượng tasks trên Card Dashboard
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      {/* Tầng 1: KPI Cards cho Nhân viên vận hành */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Doanh thu tháng này"
          value={`${stats.revenue.toLocaleString("vi-VN")} đ`}
          change={`Đạt ${stats.revenuePercentage}% chỉ tiêu`}
          type={stats.revenuePercentage >= 100 ? "positive" : "warning"}
          icon={DollarSign}
          colorClass="text-green-600 bg-green-100 dark:bg-green-900/30 border-green-200/50 hover:bg-green-50/50"
          onClick={() => handleCardClick("revenue")}
        />

        <StatCard
          label="Hội viên mới tháng này"
          value={stats.newCustomersThisMonth}
          change="Đăng ký mới trong tháng"
          type="positive"
          icon={Users}
          colorClass="text-blue-600 bg-blue-100 dark:bg-blue-900/30 border-blue-200/50 hover:bg-blue-50/50"
          onClick={() => handleCardClick("newCustomers")}
        />

        <StatCard
          label="Lượt check-in hôm nay"
          value={stats.todayCheckIns}
          change={checkInChangeText}
          type={stats.checkInChange > 0 ? "positive" : stats.checkInChange < 0 ? "negative" : "muted"}
          icon={Activity}
          colorClass="text-purple-600 bg-purple-100 dark:bg-purple-900/30 border-purple-200/50 hover:bg-purple-50/50"
          onClick={() => handleCardClick("checkIn")}
        />

        <StatCard
          label="Ghi chú ca trực"
          value={
            stats.upcomingTask
              ? `Lúc ${stats.upcomingTask.timeSlot}`
              : stats.pendingTasksCount > 0
                ? `${stats.pendingTasksCount} việc`
                : "Hoàn thành"
          }
          change={
            stats.upcomingTask
              ? `Cần làm: ${stats.upcomingTask.task}`
              : stats.pendingTasksCount > 0
                ? "Việc chưa làm hôm nay"
                : "Đã làm hết việc hôm nay"
          }
          type={stats.upcomingTask ? "negative" : stats.pendingTasksCount > 0 ? "warning" : "positive"}
          icon={ClipboardList}
          colorClass={
            stats.upcomingTask
              ? "text-red-600 bg-red-100 dark:bg-red-900/30 border-red-200/50 hover:bg-red-50/50 animate-pulse font-semibold"
              : "text-orange-600 bg-orange-100 dark:bg-orange-900/30 border-orange-200/50 hover:bg-orange-50/50"
          }
          onClick={() => handleCardClick("tasks")}
        />
      </div>

      {/* Tầng 2: Biểu đồ check-in theo giờ và Hoạt động gần đây */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="dashboard-card-dark lg:col-span-2 p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm">
          <div className="flex items-center gap-2 mb-6">
            <Clock className={getIconColor(Clock)} size={20} />
            <h3 className="text-lg font-semibold text-text-light dark:text-text-dark">
              Khung giờ check-in hôm nay (Giờ cao điểm)
            </h3>
          </div>
          <div className="flex h-64 items-end justify-between gap-2 border-b border-gray-100 pb-2 dark:border-gray-800">
            {peakHours.map((h, i) => {
              const max = Math.max(...peakHours.map((p) => p.count)) || 1;
              const height = (h.count / max) * 100;
              return (
                <div key={i} className="flex flex-col items-center flex-1 gap-2 group relative h-full justify-end">
                  <div className="absolute -top-8 bg-gray-800 text-white text-xs py-1 px-2 rounded opacity-0 group-hover:opacity-100 transition-opacity">
                    {h.count} lượt
                  </div>
                  <div
                    className={`w-full rounded-t-sm transition-all duration-500 ${h.count > 0 ? "bg-primary/80 hover:bg-primary" : "bg-gray-100 dark:bg-gray-700"}`}
                    style={{ height: `${height || 2}%` }}
                  />
                  <span className="text-[10px] text-gray-400 font-medium">{h.hour}h</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="dashboard-card-dark p-6 rounded-xl border border-border-light dark:border-border-dark bg-surface-light dark:bg-surface-dark shadow-sm">
          <h3 className="text-lg font-semibold text-text-light dark:text-text-dark mb-4">
            Hoạt động check-in gần đây
          </h3>
          <div className="space-y-4">
            {activities.length > 0 ? activities.map((act) => {
              const isCheckIn = act.type !== "out";
              return (
                <div key={act.id} className="flex items-center gap-4 p-2 hover:bg-gray-50 dark:hover:bg-white/5 rounded-lg transition-colors border-b border-gray-50 dark:border-gray-800 last:border-0">
                  <div className={`flex items-center justify-center size-10 rounded-full shrink-0 ${isCheckIn ? "bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400" : "bg-orange-100 text-orange-600 dark:bg-orange-900/30 dark:text-orange-400"}`}>
                    {isCheckIn ? <LogIn size={18} /> : <LogOut size={18} />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-text-light dark:text-text-dark truncate">{act.customerName}</p>
                    <div className="flex items-center gap-1">
                      <span className={`text-xs font-semibold ${isCheckIn ? "text-green-600" : "text-orange-600"}`}>
                        {isCheckIn ? "Đã Check-in" : "Đã Check-out"}
                      </span>
                      <span className="text-xs text-gray-400">• {act.time}</span>
                    </div>
                  </div>
                </div>
              );
            }) : (
              <p className="text-text-muted-light text-sm text-center py-4">Chưa có lượt check-in nào hôm nay.</p>
            )}
          </div>
        </div>
      </div>

      {/* --- POPUP MODAL 1: DOANH THU TUẦN --- */}
      {showRevenueModal && (
        <Modal title="Chi Tiết Doanh Thu Tuần Này (Thứ 2 - Chủ Nhật)" onClose={() => setShowRevenueModal(false)}>
          <div className="space-y-6">
            <div className="bg-green-50/50 p-4 rounded-xl border border-green-100 flex justify-between items-center">
              <div>
                <p className="text-sm text-green-700 font-bold">Tổng doanh thu tuần này</p>
                <p className="text-2xl font-bold text-green-600 mt-1">
                  {stats.weeklyRevenue.reduce((sum, d) => sum + d.revenue, 0).toLocaleString("vi-VN")} đ
                </p>
              </div>
              <div className="text-right">
                <span className="px-3 py-1 bg-green-100 text-green-800 rounded-full text-xs font-bold">Hóa Đơn Hợp Lệ</span>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-border-light dark:border-border-dark">
              <table className="w-full text-left border-collapse">
                <thead className="app-table-header">
                  <tr className="border-b border-border-light dark:border-border-dark bg-background-light dark:bg-background-dark text-xs font-bold text-text-light dark:text-text-dark uppercase">
                    <th className="p-4">NGÀY TRONG TUẦN</th>
                    <th className="p-4">NGÀY THÁNG</th>
                    <th className="p-4 text-right">DOANH THU</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light dark:divide-border-dark">
                  {stats.weeklyRevenue.map((d, index) => {
                    const isToday = d.date === new Date().toISOString().substring(0, 10);
                    return (
                      <tr 
                        key={index} 
                        className={`transition-colors text-sm ${isToday ? "bg-green-50/50 font-bold text-green-800" : "hover:bg-background-light dark:hover:bg-background-dark"}`}
                      >
                        <td className="p-4 flex items-center gap-2">
                          {isToday && <span className="w-2 h-2 rounded-full bg-green-500 animate-ping"></span>}
                          {d.dayName}
                        </td>
                        <td className="p-4 text-subtle-light dark:text-subtle-dark font-medium">
                          {new Date(d.date).toLocaleDateString("vi-VN")}
                        </td>
                        <td className="p-4 text-right font-bold text-text-light dark:text-text-dark">
                          {d.revenue.toLocaleString("vi-VN")} đ
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* --- POPUP MODAL 2: HỘI VIÊN MỚI TRONG THÁNG --- */}
      {showNewCustomersModal && (
        <Modal title={`Danh Sách Hội Viên Mới Đăng Ký (${stats.newCustomersThisMonth} người)`} onClose={() => setShowNewCustomersModal(false)}>
          <div className="overflow-y-auto max-h-[450px]">
            {stats.newCustomersList.length > 0 ? (
              <table className="w-full text-left border-collapse">
                <thead className="app-table-header">
                  <tr className="border-b border-border-light dark:border-border-dark bg-background-light dark:bg-background-dark text-xs font-bold text-text-light dark:text-text-dark uppercase">
                    <th className="p-3 w-[10%]">AVATAR</th>
                    <th className="p-3 w-[30%]">HỌ TÊN</th>
                    <th className="p-3 w-[20%]">SỐ ĐIỆN THOẠI</th>
                    <th className="p-3 w-[25%]">GÓI TẬP</th>
                    <th className="p-3 w-[15%]">HỌC PHÍ</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-light dark:divide-border-dark">
                  {stats.newCustomersList.map((customer) => (
                    <tr key={customer._id} className="hover:bg-background-light dark:hover:bg-background-dark transition-colors text-sm">
                      <td className="p-3">
                        <div className="w-9 h-9 rounded-full bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark overflow-hidden flex items-center justify-center text-subtle-light dark:text-subtle-dark">
                          {customer.avatarUrl ? (
                             <img src={customer.avatarUrl} alt="" className="w-full h-full object-cover" />
                          ) : customer.avatar && customer.avatar !== "👤" ? (
                             <img src={customer.avatar} alt="" className="w-full h-full object-cover" />
                          ) : (
                             <span className="text-xs">KH</span>
                          )}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className="font-bold text-text-light dark:text-text-dark block">{customer.name}</span>
                        <span className="text-[10px] text-subtle-light dark:text-subtle-dark font-medium uppercase">{customer.code}</span>
                      </td>
                      <td className="p-3 font-semibold text-text-light dark:text-text-dark">{customer.phone}</td>
                      <td className="p-3">
                        <span className="px-2 py-0.5 text-xs font-semibold bg-blue-50 text-blue-700 border border-blue-200 rounded-full">
                          {customer.packageType}
                        </span>
                      </td>
                      <td className="p-3 font-bold text-green-600">
                        {(customer.price || 0).toLocaleString("vi-VN")} đ
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className="p-8 text-center text-gray-400">Chưa có hội viên mới đăng ký trong tháng này.</p>
            )}
          </div>
        </Modal>
      )}

      {/* --- POPUP MODAL 3: QUẢN LÝ GHI CHÚ CA TRỰC --- */}
      {showTasksModal && (
        <TeamTasksModal 
          onClose={() => {
            setShowTasksModal(false);
            refetch(); // Tải lại số lượng tasks trên Card Dashboard
          }}
        />
      )}

    </div>
  );
};

// Component Modal Chung
const Modal = ({ title, onClose, children }) => {
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  return (
    <div 
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm p-4 animate-fade-in"
      onClick={onClose}
    >
      <div 
        role="dialog" aria-modal="true" aria-label={title}
        className="max-h-[90vh] overflow-y-auto bg-surface-light dark:bg-surface-dark border border-border-light dark:border-border-dark rounded-xl shadow-xl w-full max-w-4xl overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex justify-between items-center px-6 py-4 border-b border-border-light dark:border-border-dark bg-background-light dark:bg-background-dark">
          <h3 className="text-lg font-semibold text-text-light dark:text-text-dark tracking-tight">{title}</h3>
          <button onClick={onClose} className="p-1 rounded-lg hover:bg-border-light dark:hover:bg-border-dark transition-colors text-subtle-light dark:text-subtle-dark cursor-pointer">
            <X size={20} />
          </button>
        </div>
        <div className="p-6">
          {children}
        </div>
      </div>
    </div>
  );
};

const RevenueDetailModal = ({ stats, onClose }) => {
  const total = stats.weeklyRevenue.reduce((sum, item) => sum + Number(item.revenue || 0), 0);

  return (
    <Modal title="Chi tiết doanh thu tuần này" onClose={onClose}>
      <div className="space-y-5">
        <div className="border-b border-border-light pb-4 dark:border-border-dark">
          <p className="text-xs font-medium text-text-muted-light dark:text-text-muted-dark">Tổng doanh thu từ Thứ 2 đến Chủ nhật</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-text-light dark:text-text-dark">
            {total.toLocaleString("vi-VN")} đ
          </p>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border-light dark:border-border-dark">
          <table className="min-w-[520px] w-full text-left text-sm">
            <thead className="app-table-header bg-background-light text-xs text-text-muted-light dark:bg-background-dark dark:text-text-muted-dark">
              <tr><th className="px-4 py-3 font-medium">Ngày</th><th className="px-4 py-3 font-medium">Ngày tháng</th><th className="px-4 py-3 text-right font-medium">Doanh thu</th></tr>
            </thead>
            <tbody className="divide-y divide-border-light dark:divide-border-dark">
              {stats.weeklyRevenue.map((item) => {
                const isToday = item.date === vietnamDateKey();
                return <tr key={item.date} aria-current={isToday ? 'date' : undefined} className={isToday ? 'bg-emerald-50 font-semibold dark:bg-emerald-950/40 [&>td]:font-semibold' : ''}>
                  <td className="px-4 py-3 font-medium text-text-light dark:text-text-dark">{item.dayName}</td>
                  <td className="px-4 py-3 text-text-muted-light dark:text-text-muted-dark">{new Date(item.date).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-text-light dark:text-text-dark">{Number(item.revenue || 0).toLocaleString("vi-VN")} đ</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
};

const NewCustomersModal = ({ stats, onClose }) => (
  <Modal title={`Hội viên mới trong tháng (${stats.newCustomersThisMonth})`} onClose={onClose}>
    <div className="max-h-[460px] overflow-y-auto">
      {stats.newCustomersList.length ? (
        <table className="w-full text-left text-sm">
          <thead className="app-table-header sticky top-0 bg-background-light text-xs text-text-muted-light dark:bg-background-dark dark:text-text-muted-dark">
            <tr><th className="px-3 py-3 font-medium">Hội viên</th><th className="px-3 py-3 font-medium">Liên hệ</th><th className="px-3 py-3 font-medium">Gói tập</th><th className="px-3 py-3 text-right font-medium">Giá trị</th></tr>
          </thead>
          <tbody className="divide-y divide-border-light dark:divide-border-dark">
            {stats.newCustomersList.map((customer) => (
              <tr key={customer._id}>
                <td className="px-3 py-3"><strong className="block font-medium text-text-light dark:text-text-dark">{customer.name}</strong><small className="text-text-muted-light dark:text-text-muted-dark">{customer.code}</small></td>
                <td className="px-3 py-3 text-text-light dark:text-text-dark">{customer.phone}</td>
                <td className="px-3 py-3 text-text-muted-light dark:text-text-muted-dark">{customer.packageType || "Chưa chọn"}</td>
                <td className="px-3 py-3 text-right font-semibold tabular-nums text-text-light dark:text-text-dark">{Number(customer.price || 0).toLocaleString("vi-VN")} đ</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="py-12 text-center text-sm text-text-muted-light dark:text-text-muted-dark">Chưa có hội viên mới trong tháng này.</p>
      )}
    </div>
  </Modal>
);

export default Dashboard;
