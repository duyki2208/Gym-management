import React, { useState, useEffect, useCallback } from "react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import { leadService } from "../services/leadService";
import {
  Users,
  Search,
  Plus,
  UserCheck,
  Phone,
  Mail,
  FileText,
  Trash2,
  Edit3,
  MessageSquare,
} from "lucide-react";
import PageHeader from "../components/common/PageHeader";

const Leads = () => {
  const navigate = useNavigate();
  const [leads, setLeads] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [sourceFilter, setSourceFilter] = useState("");
  const [sales, setSales] = useState([]);

  // Modals
  const [showAddModal, setShowAddModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showDetailsModal, setShowDetailsModal] = useState(false);
  
  const [selectedLead, setSelectedLead] = useState(null);
  
  // Form State
  const [formData, setFormData] = useState({
    name: "",
    phone: "",
    email: "",
    source: "facebook",
    assignedSale: "",
    note: "",
  });

  const [newNote, setNewNote] = useState("");

  const fetchLeads = useCallback(async () => {
    setLoading(true);
    try {
      const params = {};
      if (search) params.search = search;
      if (statusFilter) params.status = statusFilter;
      if (sourceFilter) params.source = sourceFilter;

      const response = await leadService.getAll(params);
      if (response.data.success) {
        setLeads(response.data.data);
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || err.message || "Không thể tải danh sách khách hàng tiềm năng");
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, sourceFilter]);

  const fetchSales = useCallback(async () => {
    try {
      const response = await leadService.getStaff();
      if (Array.isArray(response.data)) {
        setSales(response.data.filter((s) => ["sale", "sm", "pm", "manager"].includes(s.role)));
      }
    } catch (err) {
      console.error(err);
    }
  }, []);

  useEffect(() => {
    fetchLeads();
  }, [fetchLeads]);

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  const handleCreateLead = async (e) => {
    e.preventDefault();
    try {
      const response = await leadService.create(formData);
      if (response.data.success) {
        toast.success(response.data.message);
        setShowAddModal(false);
        setFormData({ name: "", phone: "", email: "", source: "facebook", assignedSale: "", note: "" });
        fetchLeads();
      } else {
        toast.error(response.data.message);
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Lỗi khi thêm khách hàng tiềm năng");
    }
  };

  const handleUpdateLead = async (e) => {
    e.preventDefault();
    try {
      const response = await leadService.update(selectedLead._id, {
        name: formData.name,
        phone: formData.phone,
        email: formData.email,
        source: formData.source,
        status: formData.status,
        assignedSale: formData.assignedSale || null,
      });
      if (response.data.success) {
        toast.success(response.data.message);
        setShowEditModal(false);
        fetchLeads();
      } else {
        toast.error(response.data.message);
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Lỗi khi cập nhật");
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!newNote.trim()) return;
    try {
      const response = await leadService.update(selectedLead._id, { note: newNote });
      if (response.data.success) {
        toast.success("Thêm ghi chú chăm sóc thành công");
        setSelectedLead(response.data.data);
        setNewNote("");
        fetchLeads();
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Lỗi thêm ghi chú");
    }
  };

  const handleConvertLead = async (lead) => {
    try {
      const response = await leadService.convert(lead._id);
      if (response.data.success) {
        toast.success("Đã chuyển đổi thành công! Chuyển hướng tới trang đăng ký.");
        
        // Redirect to /customers with prefilled query string
        const params = new URLSearchParams({
          convertName: response.data.data.name,
          convertPhone: response.data.data.phone,
          convertEmail: response.data.data.email,
          convertSource: response.data.data.source,
          convertStaff: response.data.data.assignedStaff || "",
        });
        navigate(`/customers?${params.toString()}`);
      } else {
        toast.error(response.data.message);
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Lỗi chuyển đổi hội viên");
    }
  };

  const handleDeleteLead = async (id) => {
    if (!window.confirm("Bạn có chắc chắn muốn xóa khách hàng tiềm năng này?")) return;
    try {
      const response = await leadService.delete(id);
      if (response.data.success) {
        toast.success(response.data.message);
        fetchLeads();
      }
    } catch (err) {
      console.error(err);
      toast.error(err.response?.data?.message || "Lỗi xóa");
    }
  };

  const getStatusBadge = (status) => {
    switch (status) {
      case "new":
        return <span className="rounded-full border border-blue-100 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-600">Mới</span>;
      case "contacted":
        return <span className="rounded-full border border-yellow-100 bg-yellow-50 px-2.5 py-1 text-xs font-medium text-yellow-700">Đang chăm sóc</span>;
      case "trial":
        return <span className="rounded-full border border-purple-100 bg-purple-50 px-2.5 py-1 text-xs font-medium text-purple-700">Tập thử</span>;
      case "converted":
        return <span className="rounded-full border border-green-100 bg-green-50 px-2.5 py-1 text-xs font-medium text-green-700">Đã chốt</span>;
      case "lost":
        return <span className="rounded-full border border-red-100 bg-red-50 px-2.5 py-1 text-xs font-medium text-red-700">Thất bại</span>;
      default:
        return <span className="rounded-full bg-gray-50 px-2.5 py-1 text-xs font-medium text-gray-600">Không rõ</span>;
    }
  };

  const getSourceLabel = (source) => {
    const dict = { facebook: "Facebook", hotline: "Hotline", referral: "Giới thiệu", web: "Website", other: "Khác" };
    return dict[source] || source;
  };

  return (
    <div className="mx-auto flex max-w-7xl flex-col gap-5 font-display">
      <PageHeader
        meta="Khách hàng"
        title="Khách tiềm năng"
        description="Theo dõi quá trình chăm sóc, phân công Sale và chuyển đổi thành hội viên."
        icon={Users}
        actions={(
          <button
            onClick={() => {
              setFormData({ name: "", phone: "", email: "", source: "facebook", assignedSale: "", note: "" });
              setShowAddModal(true);
            }}
            className="flex h-10 shrink-0 cursor-pointer items-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-text-light transition-colors hover:bg-primary-hover"
          >
            <Plus size={17} /> Thêm khách tiềm năng
          </button>
        )}
      />

      <section className="rounded-lg border border-border-light bg-surface-light dark:border-border-dark dark:bg-surface-dark">
      {/* Filters & Search */}
      <div className="grid grid-cols-1 gap-3 border-b border-border-light p-4 dark:border-border-dark md:grid-cols-4">
        <div className="relative md:col-span-2">
          <Search className="absolute left-3 top-3 text-subtle-light dark:text-subtle-dark" size={18} />
          <input
            type="text"
            placeholder="Tìm theo tên hoặc số điện thoại..."
            className="w-full pl-10 pr-4 py-2 bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark text-text-light dark:text-text-dark placeholder:text-subtle-light dark:placeholder:text-subtle-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select
          className="w-full p-2 bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark text-text-light dark:text-text-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm cursor-pointer"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
        >
          <option value="">Tất cả trạng thái</option>
          <option value="new">Mới</option>
          <option value="contacted">Đang chăm sóc</option>
          <option value="trial">Tập thử</option>
          <option value="converted">Đã chốt</option>
          <option value="lost">Thất bại</option>
        </select>
        <select
          className="w-full p-2 bg-background-light dark:bg-background-dark border border-border-light dark:border-border-dark text-text-light dark:text-text-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm cursor-pointer"
          value={sourceFilter}
          onChange={(e) => setSourceFilter(e.target.value)}
        >
          <option value="">Tất cả nguồn khách</option>
          <option value="facebook">Facebook</option>
          <option value="hotline">Hotline</option>
          <option value="referral">Giới thiệu</option>
          <option value="web">Website</option>
          <option value="other">Khác</option>
        </select>
      </div>

      {/* Leads Table */}
      <div className="overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-gray-400">Đang tải dữ liệu...</div>
        ) : leads.length === 0 ? (
          <div className="p-10 text-center text-gray-400">Không tìm thấy khách hàng tiềm năng nào.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead className="app-table-header">
                <tr className="border-b border-border-light bg-background-light text-xs font-medium text-text-muted-light dark:border-border-dark dark:bg-background-dark dark:text-text-muted-dark">
                  <th className="px-5 py-3">Khách hàng</th>
                  <th className="px-5 py-3">Nguồn</th>
                  <th className="px-5 py-3">Trạng thái</th>
                  <th className="px-5 py-3">Sale phụ trách</th>
                  <th className="px-5 py-3">Ngày tạo</th>
                  <th className="px-5 py-3 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-light dark:divide-border-dark text-sm">
                {leads.map((lead) => (
                  <tr
                    key={lead._id}
                    onClick={() => { setSelectedLead(lead); setShowDetailsModal(true); }}
                    className="cursor-pointer transition-colors hover:bg-background-light/70 dark:hover:bg-background-dark/70"
                  >
                    <td className="px-5 py-3.5">
                      <div>
                        <p className="font-medium text-text-light dark:text-text-dark">{lead.name}</p>
                        <div className="flex gap-4 text-xs text-subtle-light dark:text-subtle-dark mt-1">
                          <span className="flex items-center gap-1"><Phone size={12} /> {lead.phone}</span>
                          {lead.email && <span className="flex items-center gap-1"><Mail size={12} /> {lead.email}</span>}
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5 text-subtle-light dark:text-subtle-dark">
                      {getSourceLabel(lead.source)}
                    </td>
                    <td className="px-5 py-3.5">
                      {getStatusBadge(lead.status)}
                    </td>
                    <td className="px-5 py-3.5 font-medium text-gray-600 dark:text-gray-300">
                      {lead.assignedSale ? lead.assignedSale.fullName || lead.assignedSale.username : <span className="text-gray-400 italic">Chưa phân phối</span>}
                    </td>
                    <td className="px-5 py-3.5 text-xs text-gray-500">
                      {new Date(lead.createdAt).toLocaleDateString("vi-VN")}
                    </td>
                    <td className="px-5 py-3.5" onClick={(event) => event.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => {
                            setSelectedLead(lead);
                            setShowDetailsModal(true);
                          }}
                          title="Lịch sử chăm sóc"
                          className="p-1.5 hover:bg-blue-50 text-blue-600 rounded-lg transition-colors"
                        >
                          <MessageSquare size={16} />
                        </button>
                        {lead.status !== "converted" && (
                          <button
                            onClick={() => handleConvertLead(lead)}
                            title="Chuyển đổi thành hội viên chính thức"
                            className="p-1.5 hover:bg-green-50 text-green-600 rounded-lg transition-colors"
                          >
                            <UserCheck size={16} />
                          </button>
                        )}
                        <button
                          onClick={() => {
                            setSelectedLead(lead);
                            setFormData({
                              name: lead.name,
                              phone: lead.phone,
                              email: lead.email,
                              source: lead.source,
                              status: lead.status,
                              assignedSale: lead.assignedSale?._id || "",
                            });
                            setShowEditModal(true);
                          }}
                          title="Chỉnh sửa"
                          className="p-1.5 hover:bg-gray-100 text-gray-600 rounded-lg transition-colors"
                        >
                          <Edit3 size={16} />
                        </button>
                        <button
                          onClick={() => handleDeleteLead(lead._id)}
                          title="Xóa"
                          className="p-1.5 hover:bg-red-50 text-red-600 rounded-lg transition-colors"
                        >
                          <Trash2 size={16} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      </section>

      {/* Add Lead Modal */}
      {showAddModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-blur-xs">
          <form onSubmit={handleCreateLead} className="bg-surface-light dark:bg-surface-dark rounded-xl border border-border-light dark:border-border-dark shadow-xl max-w-md w-full max-h-[90vh] overflow-hidden flex flex-col">
            <div className="bg-surface-light dark:bg-surface-dark px-6 py-4 border-b border-border-light dark:border-border-dark shrink-0">
              <h3 className="font-semibold text-lg text-text-light dark:text-text-dark">Thêm khách hàng tiềm năng</h3>
            </div>
            <div className="p-6 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Tên khách hàng *</label>
                <input
                  type="text"
                  required
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Số điện thoại *</label>
                <input
                  type="tel"
                  required
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Email</label>
                <input
                  type="email"
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Nguồn khách</label>
                  <select
                    className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                    value={formData.source}
                    onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                  >
                    <option value="facebook">Facebook</option>
                    <option value="hotline">Hotline</option>
                    <option value="referral">Giới thiệu</option>
                    <option value="web">Website</option>
                    <option value="other">Khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Nhân viên phụ trách</label>
                  <select
                    className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                    value={formData.assignedSale}
                    onChange={(e) => setFormData({ ...formData, assignedSale: e.target.value })}
                  >
                    <option value="">-- Phân công --</option>
                    {sales.map((s) => (
                      <option key={s._id} value={s._id}>
                        {s.fullName || s.username} ({s.role.toUpperCase()})
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Ghi chú chăm sóc đầu tiên</label>
                <textarea
                  rows={3}
                  placeholder="Ví dụ: Quan tâm gói tập 3 tháng, muốn tập thử..."
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark placeholder:text-subtle-light dark:placeholder:text-subtle-dark"
                  value={formData.note}
                  onChange={(e) => setFormData({ ...formData, note: e.target.value })}
                />
              </div>
            </div>
            <div className="px-6 py-4 bg-background-light dark:bg-background-dark border-t border-border-light dark:border-border-dark flex justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 bg-surface-light dark:bg-surface-dark border border-border-light dark:border-border-dark text-subtle-light dark:text-subtle-dark rounded-lg font-medium hover:bg-border-light dark:hover:bg-border-dark text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-primary text-text-light rounded-lg font-semibold hover:bg-primary/90 text-sm shadow-sm transition-all cursor-pointer"
              >
                Lưu lại
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit Lead Modal */}
      {showEditModal && selectedLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-blur-xs">
          <form onSubmit={handleUpdateLead} className="bg-surface-light dark:bg-surface-dark rounded-xl border border-border-light dark:border-border-dark shadow-xl max-w-md w-full max-h-[90vh] overflow-hidden flex flex-col">
            <div className="bg-surface-light dark:bg-surface-dark px-6 py-4 border-b border-border-light dark:border-border-dark shrink-0">
              <h3 className="font-semibold text-lg text-text-light dark:text-text-dark">Cập nhật khách hàng tiềm năng</h3>
            </div>
            <div className="p-6 flex flex-col gap-4 overflow-y-auto custom-scrollbar">
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Tên khách hàng *</label>
                <input
                  type="text"
                  required
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Số điện thoại *</label>
                <input
                  type="tel"
                  required
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.phone}
                  onChange={(e) => setFormData({ ...formData, phone: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Email</label>
                <input
                  type="email"
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.email}
                  onChange={(e) => setFormData({ ...formData, email: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Nguồn khách</label>
                  <select
                    className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                    value={formData.source}
                    onChange={(e) => setFormData({ ...formData, source: e.target.value })}
                  >
                    <option value="facebook">Facebook</option>
                    <option value="hotline">Hotline</option>
                    <option value="referral">Giới thiệu</option>
                    <option value="web">Website</option>
                    <option value="other">Khác</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Trạng thái</label>
                  <select
                    className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                    value={formData.status}
                    onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                  >
                    <option value="new">Mới</option>
                    <option value="contacted">Đang chăm sóc</option>
                    <option value="trial">Tập thử</option>
                    <option value="converted">Đã chốt</option>
                    <option value="lost">Thất bại</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-1">Nhân viên phụ trách</label>
                <select
                  className="w-full p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-background-light dark:bg-background-dark text-text-light dark:text-text-dark"
                  value={formData.assignedSale}
                  onChange={(e) => setFormData({ ...formData, assignedSale: e.target.value })}
                >
                  <option value="">-- Phân công --</option>
                  {sales.map((s) => (
                    <option key={s._id} value={s._id}>
                      {s.fullName || s.username} ({s.role.toUpperCase()})
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="px-6 py-4 bg-background-light dark:bg-background-dark border-t border-border-light dark:border-border-dark flex justify-end gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setShowEditModal(false)}
                className="px-4 py-2 bg-surface-light dark:bg-surface-dark border border-border-light dark:border-border-dark text-subtle-light dark:text-subtle-dark rounded-lg font-medium hover:bg-border-light dark:hover:bg-border-dark text-sm cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                className="px-4 py-2 bg-primary text-text-light rounded-lg font-semibold hover:bg-primary/90 text-sm shadow-sm transition-all cursor-pointer"
              >
                Cập nhật
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Details & Care Notes Modal */}
      {showDetailsModal && selectedLead && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4 backdrop-blur-xs">
          <div className="bg-surface-light dark:bg-surface-dark rounded-xl border border-border-light dark:border-border-dark shadow-xl max-w-lg w-full overflow-hidden flex flex-col max-h-[85vh]">
            <div className="bg-surface-light dark:bg-surface-dark px-6 py-4 border-b border-border-light dark:border-border-dark flex justify-between items-center shrink-0">
              <div>
                <h3 className="font-semibold text-lg text-text-light dark:text-text-dark">{selectedLead.name}</h3>
                <p className="text-xs text-subtle-light dark:text-subtle-dark">{selectedLead.phone}</p>
              </div>
              {getStatusBadge(selectedLead.status)}
            </div>

            {/* Care Notes List */}
            <div className="p-6 overflow-y-auto flex-1 flex flex-col gap-4">
              <h4 className="font-bold text-text-light dark:text-text-dark border-b border-border-light dark:border-border-dark pb-2 flex items-center gap-1.5 text-sm">
                <FileText size={16} /> Lịch sử chăm sóc ({selectedLead.notes?.length || 0})
              </h4>
              
              {selectedLead.notes && selectedLead.notes.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {selectedLead.notes.map((n, i) => (
                    <div key={i} className="bg-background-light dark:bg-background-dark p-3.5 rounded-lg border border-border-light dark:border-border-dark">
                      <div className="flex justify-between items-center mb-1 text-xs font-semibold text-subtle-light dark:text-subtle-dark">
                        <span className="text-primary font-bold">{n.author}</span>
                        <span>{new Date(n.date).toLocaleString("vi-VN")}</span>
                      </div>
                      <p className="text-text-light dark:text-text-dark text-sm leading-relaxed whitespace-pre-line">{n.note}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-subtle-light dark:text-subtle-dark italic text-center py-6 text-sm">Chưa có nhật ký chăm sóc nào</p>
              )}
            </div>

            {/* Add New Note */}
            <form onSubmit={handleAddNote} className="p-6 bg-background-light dark:bg-background-dark border-t border-border-light dark:border-border-dark shrink-0">
              <label className="block text-xs font-medium text-subtle-light dark:text-subtle-dark mb-2">Thêm ghi chú chăm sóc mới</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  placeholder="Nhập nội dung trao đổi..."
                  className="flex-1 p-2.5 border border-border-light dark:border-border-dark rounded-lg outline-none focus:ring-2 focus:ring-primary text-sm bg-surface-light dark:bg-surface-dark text-text-light dark:text-text-dark placeholder:text-subtle-light dark:placeholder:text-subtle-dark"
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                />
                <button
                  type="submit"
                  disabled={!newNote.trim()}
                  className="px-4 py-2.5 bg-primary text-text-light rounded-lg font-bold hover:bg-primary/90 text-sm shadow-md transition-all disabled:opacity-50 cursor-pointer"
                >
                  Gửi
                </button>
              </div>
            </form>

            <div className="px-6 py-4 bg-gray-100 flex justify-end shrink-0">
              <button
                type="button"
                onClick={() => setShowDetailsModal(false)}
                className="px-4 py-2 bg-gray-300 text-gray-700 rounded-xl font-bold hover:bg-gray-400 text-sm"
              >
                Đóng lại
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default Leads;
