import { useEffect, useId, useRef, useState } from 'react';
import { Bell, ChevronDown, MoreVertical, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import { useConfirm } from '../../context/ConfirmContext';
import { normalizeTaskRole, taskAssigneeTeam, normalizeTaskTimeSlot, taskRoleLabels, taskTeamLabels, todoTabs, taskInitials, taskTimeState, taskDuration, todoTaskGroup } from '../../utils/shiftTodoPresentation';
import './shiftTodo.css';

const idOf = value => String(value?._id || value || '');
const vietnamDate = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const freshForm = () => ({ timeSlot: '', title: '', assigneeType: 'team', assignedTo: '', remindBeforeMinutes: 15, repeat: 'none' });
const formatTime = value => new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' });

export default function TeamTasksModal({ onClose }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const confirm = useConfirm();
  const role = normalizeTaskRole(user?.role);
  const fallbackTabs = todoTabs(role);
  const [tab, setTab] = useState(() => { const target = new URLSearchParams(window.location.search).get('taskTab'); return fallbackTabs.some(item => item.id === target) ? target : fallbackTabs[1]?.id || 'self'; });
  const [filter, setFilter] = useState('all');
  const [form, setForm] = useState(freshForm);
  const [editing, setEditing] = useState(null);
  const [popup, setPopup] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now);
  const dialog = useRef(null);
  const timeInput = useRef(null);
  const titleId = useId();
  const requestedDate = new URLSearchParams(window.location.search).get('taskDate');
  const selectedDate = /^\d{4}-\d{2}-\d{2}$/.test(requestedDate || '') && Number.isFinite(+new Date(`${requestedDate}T12:00:00+07:00`)) ? requestedDate : vietnamDate();
  const personal = tab === 'self';
  const query = useQuery({
    queryKey: ['shiftTodos', user?._id || user?.id, user?.activeBranch, user?.role, tab, selectedDate],
    queryFn: async () => {
      const { data } = await api.get('/team-tasks', { params: { tab, date: selectedDate } });
      if (!data.success || !Array.isArray(data.data)) throw new Error('Không thể tải danh sách công việc.');
      return data;
    },
    refetchInterval: 30000,
    refetchIntervalInBackground: false,
  });
  const assignees = useQuery({
    queryKey: ['shiftTaskAssignees', user?._id || user?.id, user?.activeBranch, role, tab],
    enabled: !personal,
    queryFn: async () => (await api.get('/team-tasks/assignees', { params: { team: tab } })).data.members,
  });
  const tasks = query.data?.data || [];
  const tabs = query.data?.tabs || fallbackTabs;
  const members = query.data?.members || [];
  const completed = tasks.filter(task => task.isCompleted).length;
  const overdue = tasks.filter(task => taskTimeState(task, now).overdue).length;
  const filterOptions = personal
    ? [['all', 'Tất cả'], ['assigned', 'Được giao'], ['self', 'Tự thêm'], ['pending', 'Chưa xong'], ['overdue', `Quá hạn · ${overdue}`]]
    : [['all', 'Tất cả'], ...(role === 'admin' ? [['mine', 'Của tôi']] : []), ['pending', 'Chưa xong'], ['overdue', `Quá hạn · ${overdue}`]];
  const visible = tasks.filter(task => {
    if (filter === 'pending') return !task.isCompleted;
    if (filter === 'overdue') return taskTimeState(task, now).overdue;
    if (filter === 'self') return task.assigneeType === 'self';
    if (filter === 'assigned') return task.assigneeType !== 'self';
    if (filter === 'mine') return idOf(task.assignedTo) === idOf(user?._id || user?.id) || task.assigneeType === 'self';
    return true;
  });

  useEffect(() => {
    const previous = document.activeElement;
    const oldOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialog.current?.focus();
    return () => { document.body.style.overflow = oldOverflow; previous?.focus?.(); };
  }, []);
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const onKey = event => {
      if (event.key === 'Escape' && !busy) { event.preventDefault(); onClose(); }
      if (event.key === 'Tab') {
        const items = [...dialog.current.querySelectorAll('button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]')].filter(element => element.getClientRects().length);
        const first = items[0], last = items.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, busy]);
  useEffect(() => {
    const close = event => { if (!event.target.closest('.shift-todo-popup-wrap')) setPopup(null); };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);

  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['shiftTodos'] }),
      queryClient.invalidateQueries({ queryKey: ['dashboardStats'] }),
      queryClient.invalidateQueries({ queryKey: ['notifications'] }),
    ]);
    window.dispatchEvent(new Event('app-data-changed'));
  };
  const mutate = async operation => {
    setBusy(true); setError('');
    try { await operation(); await refresh(); return true; }
    catch (err) { setError(err.response?.data?.message || err.message || 'Không thể lưu công việc.'); return false; }
    finally { setBusy(false); }
  };
  const switchTab = next => {
    if (busy) return;
    setTab(next); setFilter('all'); setPopup(null); setEditing(null); setForm(freshForm()); setError('');
  };
  const addTask = async event => {
    event.preventDefault();
    if (!form.timeSlot.trim() || !form.title.trim()) { setError('Vui lòng nhập khung giờ và nội dung công việc.'); return; }
    if (!personal && form.assigneeType === 'user' && !form.assignedTo) { setError('Vui lòng chọn người nhận việc.'); return; }
    const data = { ...form, timeSlot: normalizeTaskTimeSlot(form.timeSlot) || form.timeSlot, date: selectedDate, assigneeType: personal ? 'self' : form.assigneeType, assignedTo: personal || form.assigneeType === 'team' ? null : form.assignedTo, team: personal ? null : tab };
    if (await mutate(() => editing ? api.put(`/team-tasks/${editing}`, data) : api.post('/team-tasks', data))) {
      setForm(previous => ({ ...previous, timeSlot: '', title: '' })); setEditing(null); timeInput.current?.focus();
    }
  };
  const editTask = task => {
    setPopup(null); setEditing(task._id);
    setForm({ timeSlot: task.timeSlot, title: task.task || task.title, assigneeType: task.assigneeType, assignedTo: idOf(task.assignedTo), remindBeforeMinutes: task.remindBeforeMinutes === undefined ? 15 : task.remindBeforeMinutes, repeat: task.repeat || 'none' });
    timeInput.current?.focus();
  };
  const deleteTask = async task => {
    setPopup(null);
    if (!await confirm({ title: 'Xóa công việc', message: task.repeat === 'daily' ? 'Xóa việc này và ngừng tạo các bản lặp tiếp theo? Các ngày đã tạo khác vẫn được giữ lại.' : 'Bạn có chắc muốn xóa công việc này?', type: 'danger' })) return;
    await mutate(() => api.delete(`/team-tasks/${task._id}`));
  };
  const dayLabel = new Intl.DateTimeFormat('vi-VN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date(`${selectedDate}T12:00:00+07:00`));
  const row = task => {
    const state = taskTimeState(task, now);
    const creator = idOf(task.createdBy) === idOf(user?._id || user?.id);
    const sourceRole = taskRoleLabels[task.createdByRole || task.createdBy?.role] || 'quản lý';
    return <div key={task._id} className={`shift-todo-row${task.isCompleted ? ' done' : state.overdue ? ' late' : ''}`}>
      <label className="shift-todo-check-hit"><input type="checkbox" className="shift-todo-checkbox" aria-label={`Hoàn thành: ${task.task || task.title}`} checked={task.isCompleted} disabled={busy || !task.canComplete || (task.isCompleted && !task.canEdit)} onChange={event => mutate(() => api.put(`/team-tasks/${task._id}`, { isCompleted: event.target.checked }))} /></label>
      <div className="shift-todo-task-main">
        <div className="shift-todo-task-title">{task.task || task.title}</div>
        <div className="shift-todo-tags">
          <span className={`shift-todo-tag${state.soon ? ' amber' : ''}`}>{task.timeSlot}{state.soon ? ` · còn ${state.minutes >= 55 ? '1 giờ' : taskDuration(state.minutes)}` : ''}</span>
          {!personal && task.assigneeType !== 'self' && <span className="shift-todo-tag"><span className="shift-todo-avatar small">{task.assigneeType === 'team' ? ({ sale: 'ĐS', pt: 'PT', reception: 'LT' })[task.team] : taskInitials(task.assignedTo?.fullName || task.assignedTo?.username)}</span>{task.assigneeType === 'team' ? 'Cả đội' : task.assignedTo?.fullName || task.assignedTo?.username || 'Nhân viên'}</span>}
          {task.assigneeType === 'self' ? <span className="shift-todo-tag">Tự thêm</span> : personal || !creator ? <span className="shift-todo-tag green">Được giao bởi {sourceRole}</span> : null}
          {task.isCompleted && task.completedAt ? <span className="shift-todo-tag green">Xong lúc {formatTime(task.completedAt)}{task.completedBy?.fullName ? ` · ${task.completedBy.fullName}` : ''}</span> : state.overdue ? <span className="shift-todo-tag red">Quá hạn {taskDuration(state.minutes)}</span> : task.remindBeforeMinutes !== null && <span className="shift-todo-tag">Nhắc trước {task.remindBeforeMinutes ?? 15} phút</span>}
          {task.repeat === 'daily' && <span className="shift-todo-tag green">Lặp hằng ngày</span>}
        </div>
      </div>
      {task.canEdit && task.assigneeType !== 'self' && state.overdue && <button type="button" className="shift-todo-icon" aria-label="Nhắc lại ngay" title="Nhắc lại ngay" disabled={busy} onClick={async () => { if (await mutate(() => api.post(`/team-tasks/${task._id}/remind`))) toast.success('Đã gửi nhắc tới người nhận'); }}><Bell size={20} strokeWidth={2} /></button>}
      {task.canEdit && <div className="shift-todo-popup-wrap"><button type="button" className="shift-todo-icon" aria-label={`Thêm tùy chọn: ${task.task || task.title}`} aria-expanded={popup === task._id} onClick={() => setPopup(popup === task._id ? null : task._id)}><MoreVertical size={20} /></button>{popup === task._id && <div className="shift-todo-popup row-menu" role="menu"><button type="button" role="menuitem" onClick={() => editTask(task)}>Sửa công việc</button><button type="button" role="menuitem" className="danger" onClick={() => deleteTask(task)}>Xóa công việc</button></div>}</div>}
    </div>;
  };
  return <div className="shift-todo-backdrop" onClick={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section ref={dialog} tabIndex={-1} className="shift-todo-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}>
      <header className="shift-todo-header"><div><h2 id={titleId}>Ghi chú ca trực hôm nay</h2><div className="shift-todo-subtitle">{dayLabel} · {user?.fullName || user?.username} ({taskRoleLabels[role] || role})</div></div><button type="button" className="shift-todo-icon" aria-label="Đóng" disabled={busy} onClick={onClose}><X size={20} strokeWidth={2} /></button></header>
      {tabs.length > 1 && <div className="shift-todo-tabs" role="tablist" aria-label="Phạm vi công việc">{tabs.map((item, index) => <button key={item.id} id={`${titleId}-${item.id}`} type="button" role="tab" aria-controls={`${titleId}-panel`} className="shift-todo-tab" aria-selected={tab === item.id} tabIndex={tab === item.id ? 0 : -1} disabled={busy} onClick={() => switchTab(item.id)} onKeyDown={event => {
        const nextIndex = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : null;
        if (nextIndex !== null) { event.preventDefault(); switchTab(tabs[nextIndex].id); document.getElementById(`${titleId}-${tabs[nextIndex].id}`)?.focus(); }
      }}>{item.label}<span className="shift-todo-count">{item.count || 0}</span></button>)}</div>}
      <div className="shift-todo-controls">
        <div className="shift-todo-progress"><div className="shift-todo-progress-track" role="progressbar" aria-label="Tiến độ hoàn thành" aria-valuemin={0} aria-valuemax={tasks.length || 1} aria-valuenow={completed}><div className="shift-todo-progress-fill" style={{ width: `${tasks.length ? completed / tasks.length * 100 : 0}%` }} /></div><span className="shift-todo-progress-label">{completed}/{tasks.length} hoàn thành</span></div>
        <form className="shift-todo-form" onSubmit={addTask}>
          <div className="shift-todo-form-row"><input ref={timeInput} className="shift-todo-input shift-todo-time" aria-label="Khung giờ" title="Có thể nhập 8-9, 8 - 9, 16 - 17 h hoặc 8:30; hệ thống hiểu theo giờ 24 tiếng." placeholder="Khung giờ" maxLength={50} value={form.timeSlot} onChange={event => setForm({ ...form, timeSlot: event.target.value })} onBlur={() => setForm(previous => ({ ...previous, timeSlot: normalizeTaskTimeSlot(previous.timeSlot) || previous.timeSlot }))} /><input className="shift-todo-input shift-todo-title-input" aria-label="Nội dung công việc" placeholder="Thêm việc mới và nhấn Enter…" maxLength={1000} value={form.title} onChange={event => setForm({ ...form, title: event.target.value })} /><button type="submit" className="shift-todo-add" disabled={busy}>{busy ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : '+ Thêm việc'}</button></div>
          <div className="shift-todo-chips">
            {!personal && <><button type="button" className={`shift-todo-chip${form.assigneeType === 'team' ? ' selected' : ''}`} aria-pressed={form.assigneeType === 'team'} onClick={() => setForm({ ...form, assigneeType: 'team', assignedTo: '' })}>Giao cho: Cả đội</button><button type="button" className={`shift-todo-chip${form.assigneeType === 'user' ? ' selected' : ''}`} aria-pressed={form.assigneeType === 'user'} onClick={() => setForm({ ...form, assigneeType: 'user' })}>Giao cho: Cá nhân <ChevronDown size={14} /></button>{form.assigneeType === 'user' && <select className="shift-todo-assignee-select" aria-label="Chọn người nhận" value={form.assignedTo} onChange={event => setForm({ ...form, assignedTo: event.target.value })}><option value="">Chọn người nhận</option>{(assignees.data || []).filter(member => taskAssigneeTeam(member.role) === tab).map(member => <option key={member._id} value={member._id}>{member.fullName || member.username} ({taskRoleLabels[member.role]})</option>)}</select>}</>}
            <div className="shift-todo-popup-wrap"><button type="button" className="shift-todo-chip" aria-expanded={popup === 'reminder'} onClick={() => setPopup(popup === 'reminder' ? null : 'reminder')}>{form.remindBeforeMinutes === null ? 'Không nhắc trước' : `Nhắc trước ${form.remindBeforeMinutes} phút`}</button>{popup === 'reminder' && <div className="shift-todo-popup" role="menu">{[null, 0, 5, 10, 15, 30, 60].map(value => <button key={value ?? 'off'} type="button" role="menuitemradio" aria-checked={form.remindBeforeMinutes === value} onClick={() => { setForm({ ...form, remindBeforeMinutes: value }); setPopup(null); }}>{value === null ? 'Tắt nhắc trước' : value === 0 ? 'Nhắc đúng hạn' : `Trước ${value} phút`}</button>)}</div>}</div>
            <button type="button" className={`shift-todo-chip${form.repeat === 'daily' ? ' repeating' : ''}`} aria-pressed={form.repeat === 'daily'} onClick={() => setForm({ ...form, repeat: form.repeat === 'daily' ? 'none' : 'daily' })}>Lặp hằng ngày</button>
            {editing && <button type="button" className="shift-todo-chip" onClick={() => { setEditing(null); setForm(freshForm()); }}>Hủy sửa</button>}
          </div>
          {personal && <p className="shift-todo-private">Việc bạn tự thêm chỉ mình bạn nhìn thấy.</p>}
          {!personal && assignees.isError && <p className="shift-todo-error">Không thể tải thành viên. <button type="button" onClick={() => assignees.refetch()}>Thử lại</button></p>}
          {error && <p className="shift-todo-error" role="alert">{error}</p>}
        </form>
        <div className="shift-todo-filters" role="group" aria-label="Lọc công việc">{filterOptions.map(([value, label]) => <button key={value} type="button" className={`shift-todo-filter${filter === value ? ' active' : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>)}</div>
      </div>
      <div id={`${titleId}-panel`} className="shift-todo-list" role="tabpanel" aria-label={personal ? 'Việc của tôi' : taskTeamLabels[tab]}>
        {query.isLoading ? <div className="shift-todo-empty" role="status">Đang tải công việc…</div> : query.isError ? <div className="shift-todo-error" role="alert">Không thể tải công việc. <button type="button" onClick={() => query.refetch()}>Thử lại</button></div> : <>
          {!personal && members.length > 0 && <><div className="shift-todo-section" style={{ marginTop: 16 }}>Thành viên</div><div className="shift-todo-members">{members.map(member => <div key={member._id} className="shift-todo-member"><div className="shift-todo-member-head"><span className="shift-todo-avatar">{taskInitials(member.fullName || member.username)}</span><span>{member.fullName || member.username}</span></div><div className="shift-todo-member-summary">{member.completed}/{member.total} việc {member.overdue > 0 && <> · <b>{member.overdue} trễ</b></>}</div><div className="shift-todo-mini-track"><div className="shift-todo-mini-fill" style={{ width: `${member.total ? member.completed / member.total * 100 : 0}%` }} /></div></div>)}</div></>}
          {!visible.length ? <div className="shift-todo-empty">{tasks.length ? 'Không có việc phù hợp với bộ lọc.' : personal ? 'Chưa có việc. Thêm việc riêng của bạn ở trên.' : 'Chưa có công việc cho đội này.'}</div> : ['Buổi sáng', 'Buổi chiều'].map(group => {
            const items = visible.filter(task => todoTaskGroup(task) === group);
            return items.length ? <section key={group} aria-label={group}><h3 className="shift-todo-section">{group}<span className="shift-todo-tag">{items.filter(task => task.isCompleted).length}/{items.length}</span></h3>{items.map(row)}</section> : null;
          })}
        </>}
      </div>
    </section>
  </div>;
}
