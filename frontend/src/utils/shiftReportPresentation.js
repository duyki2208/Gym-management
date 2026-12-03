import { posDayLabel, posMoney, posTime } from './posOrderPresentation.js';

export const SHIFT_REPORT_PART_NAMES = {
  money: 'Tiền',
  goods: 'Hàng hóa',
  documents: 'Hồ sơ',
  sales_performance: 'Doanh thu Sale',
  sale_contracts: 'Hợp đồng Sale',
  pt_sessions: 'Buổi tập PT',
  pt_revenue: 'Doanh thu PT',
};

export const SHIFT_REPORT_ROLE_LABELS = {
  reception: 'Lễ tân',
  recep: 'Lễ tân',
  sale: 'Sale',
  pt: 'PT',
};

export const SHIFT_REPORT_STATUS_NAMES = {
  draft: 'Nháp',
  submitted: 'Đã gửi',
  needs_changes: 'Cần bổ sung',
  confirmed: 'Đã xác nhận',
};

export const SHIFT_REPORT_COMPARISON_NAMES = {
  pending: 'Chưa đủ dữ liệu đối chiếu',
  matched: 'Khớp',
  difference: 'Có chênh lệch',
};

export const SHIFT_REPORT_RESOLUTION_NAMES = {
  open: 'Chưa xử lý',
  investigating: 'Đang xác minh',
  resolved: 'Đã xử lý',
};

export const SHIFT_REPORT_OUTCOME_NAMES = {
  explained: 'Đã giải thích nguyên nhân',
  inventory_loss: 'Ghi nhận mất hàng',
  compensation_recorded: 'Đã bồi hoàn theo chứng từ',
  inventory_adjusted: 'Đã điều chỉnh kho theo phiếu',
  other: 'Kết quả khác',
};

const STAFF_REPORT_ROLES = ['reception', 'recep', 'sale', 'pt'];
const REVIEWER_ROLES = ['admin', 'om', 'manager', 'accountant', 'sm', 'pm'];

export const hasOwnShiftReportForm = role => STAFF_REPORT_ROLES.includes(role);
export const canReviewShiftReports = role => REVIEWER_ROLES.includes(role);
export const defaultShiftReportView = role => (!hasOwnShiftReportForm(role) && canReviewShiftReports(role) ? 'all' : 'mine');

export const normalizePhoneDigits = value => String(value || '').replace(/\D/g, '');

export const toVietnamDatetimeInput = value => {
  const date = new Date(value);
  if (!Number.isFinite(+date)) return '';
  return new Date(+date + 7 * 3600000).toISOString().slice(0, 19);
};

export const normalizeCountedAtIso = value => {
  const raw = String(value || '').trim();
  if (!raw) return '';
  if (/(Z|[+-]\d{2}:\d{2})$/.test(raw)) return raw;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(raw)) return `${raw}:00+07:00`;
  return `${raw}+07:00`;
};

export const filterLinkableContracts = (contracts, document) => {
  const targetPhone = normalizePhoneDigits(document?.phone);
  return (contracts || []).filter(contract => (
    !contract.alreadyLinkedTempCode
    && normalizePhoneDigits(contract.customer?.phone) === targetPhone
    && contract.price === document?.value
    && contract.contractCode
    && contract.contractCode !== 'HĐ-CŨ'
  ));
};

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[ch]));

const formatMoneyText = value => `${posMoney(value)} đ`;

const formatDateTimeVi = value => value
  ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
  : '—';

export const buildShiftReportPrintHtml = ({ shift, report, previews }) => {
  const sectionsHtml = Object.entries(report?.sections || {}).map(([part, state]) => {
    const title = SHIFT_REPORT_PART_NAMES[part] || part;
    const status = SHIFT_REPORT_STATUS_NAMES[state.status] || state.status;
    const comparison = SHIFT_REPORT_COMPARISON_NAMES[state.comparison] || state.comparison;
    const content = state.content;
    const basis = state.basis || previews?.[part]?.basis;
    const rows = [];
    if (!content) {
      rows.push('<p>Chưa có bản nhập đã lưu.</p>');
    } else if (part === 'money') {
      const cashDiff = content.countedCash - (basis?.expectedCash || 0);
      rows.push(`<p>Tiền mặt thực đếm: <strong>${escapeHtml(formatMoneyText(content.countedCash))}</strong> · Kỳ vọng: ${escapeHtml(formatMoneyText(basis?.expectedCash || 0))} · Chênh lệch: ${escapeHtml(formatMoneyText(cashDiff))}</p>`);
      if (content.bankPending) {
        rows.push(`<p>Chuyển khoản ròng: Chưa đủ sao kê · Hệ thống: ${escapeHtml(formatMoneyText(basis?.expectedBankNet || 0))}</p>`);
      } else {
        const bankDiff = content.bankNet - (basis?.expectedBankNet || 0);
        rows.push(`<p>Chuyển khoản ròng khai báo: <strong>${escapeHtml(formatMoneyText(content.bankNet))}</strong> · Hệ thống: ${escapeHtml(formatMoneyText(basis?.expectedBankNet || 0))} · Chênh lệch: ${escapeHtml(formatMoneyText(bankDiff))}</p>`);
      }
      if (content.separateCash) {
        rows.push(`<p>Quỹ riêng: Có · Chứng từ: ${escapeHtml(content.cashEvidence)}</p>`);
      }
      if (content.handover) {
        const receiverName = previews?.money?.meta?.handoverReceiver?.fullName || state.handoverAccepted?.actorName || content.handover.receiverId;
        rows.push(`<p>Bàn giao tiền mặt: ${escapeHtml(formatMoneyText(content.handover.amount))} · Người nhận: ${escapeHtml(receiverName)} · ${state.handoverAccepted ? `Đã nhận lúc ${escapeHtml(formatDateTimeVi(state.handoverAccepted.at))}` : 'Chờ người nhận xác nhận'}</p>`);
      }
    } else if (part === 'goods') {
      const counts = basis?.rows || [];
      if (!counts.length) {
        rows.push('<p>Chưa có dòng kiểm kê kho.</p>');
      } else {
        rows.push(`<table><thead><tr><th>Sản phẩm</th><th>Vị trí</th><th>Giờ đếm</th><th>Đếm</th><th>Sổ</th><th>Lệch</th></tr></thead><tbody>${counts.map(row => `<tr><td>${escapeHtml(row.productName)}</td><td>${escapeHtml(row.locationName)}</td><td>${escapeHtml(formatDateTimeVi(row.countedAt))}</td><td>${escapeHtml(row.quantity)}</td><td>${escapeHtml(row.expected)}</td><td>${escapeHtml(row.difference)}</td></tr>`).join('')}</tbody></table>`);
      }
    } else if (part === 'documents') {
      const docs = basis?.documents || [];
      if (content.noDocuments) rows.push('<p>Khai báo không tiếp nhận hồ sơ hợp đồng trong ca.</p>');
      if (docs.length) {
        rows.push(`<table><thead><tr><th>Mã giấy</th><th>Khách hàng</th><th>SĐT</th><th>Giá trị</th><th>Đã thu</th><th>Liên kết</th></tr></thead><tbody>${docs.map(doc => `<tr><td>${escapeHtml(doc.paperCode)}</td><td>${escapeHtml(doc.customerName)}</td><td>${escapeHtml(doc.phone)}</td><td>${escapeHtml(formatMoneyText(doc.value))}</td><td>${escapeHtml(formatMoneyText(doc.collected))}</td><td>${escapeHtml(doc.contractCode || 'Chờ liên kết')}</td></tr>`).join('')}</tbody></table>`);
      }
    } else if (basis?.kind === 'sale') {
      rows.push(`<p>Doanh thu theo nguồn hoa hồng: <strong>${escapeHtml(formatMoneyText(basis.revenue))}</strong> · Hoa hồng dự kiến: ${escapeHtml(formatMoneyText(basis.commission))} · Hợp đồng: ${escapeHtml(basis.contracts?.length || 0)}</p>`);
    } else if (basis?.kind === 'pt') {
      rows.push(`<p>Buổi hoàn thành: ${escapeHtml(basis.completedSessions)} · Đã hủy: ${escapeHtml(basis.cancelledSessions)} · Doanh thu nguồn PT: <strong>${escapeHtml(formatMoneyText(basis.revenue))}</strong></p>`);
    }
    if (content?.note) rows.push(`<p>Ghi chú: ${escapeHtml(content.note)}</p>`);
    if (state.resolution) {
      const resLabel = SHIFT_REPORT_RESOLUTION_NAMES[state.resolution.status] || state.resolution.status;
      const outcomeLabel = state.resolution.outcome ? ` (${SHIFT_REPORT_OUTCOME_NAMES[state.resolution.outcome] || state.resolution.outcome})` : '';
      rows.push(`<p>Xử lý chênh lệch: ${escapeHtml(resLabel)}${escapeHtml(outcomeLabel)}${state.resolution.reason ? ` — ${escapeHtml(state.resolution.reason)}` : ''}</p>`);
    }
    if (state.confirmedByName) {
      rows.push(`<p>Người xác nhận: ${escapeHtml(state.confirmedByName)} (${escapeHtml(formatDateTimeVi(state.confirmedAt))})</p>`);
    }
    return `<section><h2>${escapeHtml(title)} — ${escapeHtml(status)} · ${escapeHtml(comparison)}</h2>${rows.join('')}</section>`;
  }).join('');

  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>Báo cáo cuối ca ${escapeHtml(shift?.businessDate || '')}</title><style>@page{size:A4;margin:14mm}body{font:13px/1.5 Arial,sans-serif;color:#111;max-width:780px;margin:auto}h1{font-size:18px;margin:0 0 6px}h2{font-size:14px;margin:16px 0 8px;border-bottom:1px solid #d1d5db;padding-bottom:4px}p{margin:4px 0}table{width:100%;border-collapse:collapse;margin:8px 0}th,td{border:1px solid #d1d5db;padding:6px 8px;text-align:left;font-size:12px}th{background:#f3f4f6}.meta{color:#4b5563;font-size:12px;margin-bottom:12px}</style></head><body><h1>BÁO CÁO CUỐI CA</h1><div class="meta"><p>Nhân viên: <strong>${escapeHtml(shift?.staffName || '')}</strong> · Vai trò: ${escapeHtml(SHIFT_REPORT_ROLE_LABELS[shift?.staffRole] || shift?.staffRole || '')}${shift?.counterName ? ` · ${escapeHtml(shift.counterName)}` : ''}</p><p>Ngày nghiệp vụ: ${escapeHtml(posDayLabel(shift?.businessDate || ''))} · Ca: ${escapeHtml(posTime(shift?.openedAt))} → ${escapeHtml(posTime(shift?.closedAt))} · Bản lưu: ${escapeHtml(report?.version || 0)}</p></div>${sectionsHtml}<p class="meta" style="margin-top:18px">In lúc ${escapeHtml(formatDateTimeVi(new Date()))}. Số liệu theo bản lưu tại thời điểm tổng hợp.</p></body></html>`;
};
