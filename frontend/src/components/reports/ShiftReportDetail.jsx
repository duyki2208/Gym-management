import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import { Check, Printer } from 'lucide-react';
import api from '../../services/api';
import { useAuth } from '../../context/AuthContext';
import BaseModal from '../common/BaseModal';
import Button from '../common/Button';
import FormField, { inputClassName } from '../common/FormField';
import { posMoney as formatMoney } from '../../utils/posOrderPresentation';
import {
  buildShiftReportPrintHtml,
  filterLinkableContracts,
  normalizeCountedAtIso,
  normalizePhoneDigits,
  SHIFT_REPORT_COMPARISON_NAMES,
  SHIFT_REPORT_OUTCOME_NAMES,
  SHIFT_REPORT_PART_NAMES,
  SHIFT_REPORT_RESOLUTION_NAMES,
  SHIFT_REPORT_ROLE_LABELS,
  SHIFT_REPORT_STATUS_NAMES,
  toVietnamDatetimeInput,
} from '../../utils/shiftReportPresentation';

const posMoney = value => `${formatMoney(value)} đ`;

const base = '/shift-reports';
const box = 'rounded-xl border border-border-light p-4 dark:border-border-dark';
const secondary = 'text-sm text-text-secondary-light dark:text-text-secondary-dark';
const partNames = SHIFT_REPORT_PART_NAMES;
const statusNames = SHIFT_REPORT_STATUS_NAMES;
const comparisonNames = SHIFT_REPORT_COMPARISON_NAMES;
const resolutionNames = SHIFT_REPORT_RESOLUTION_NAMES;
const outcomeNames = SHIFT_REPORT_OUTCOME_NAMES;
const actionNames = {
  save: 'Lưu nháp',
  submit: 'Gửi báo cáo',
  request_changes: 'Yêu cầu bổ sung',
  confirm: 'Xác nhận',
  start_resolution: 'Bắt đầu xác minh',
  resolve: 'Ghi kết quả xử lý',
  accept_handover: 'Xác nhận nhận tiền',
};
const eventNames = {
  order_created: 'Tạo đơn',
  cash_received: 'Nhận tiền mặt',
  bank_received: 'Nhận chuyển khoản',
  bank_refund: 'Hoàn ngân hàng',
  manual_confirmation: 'Xác nhận thủ công',
};
const time = value => value ? new Date(value).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—';
const message = error => error.response?.data?.message || error.message || 'Không thể xử lý báo cáo.';

export function ReportState({ state }) {
  if (!state) return null;
  return (
    <div className="flex flex-wrap gap-2 text-xs font-medium">
      <span className="rounded-md bg-gray-100 px-2 py-1 text-gray-700 dark:bg-gray-800 dark:text-gray-200">
        {statusNames[state.status] || state.status}
      </span>
      <span
        className={`rounded-md px-2 py-1 ${
          state.comparison === 'difference'
            ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
            : state.comparison === 'matched'
              ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
              : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-orange-300'
        }`}
      >
        {comparisonNames[state.comparison] || state.comparison}
      </span>
      {state.resolution && (
        <span className="rounded-md bg-gray-100 px-2 py-1 text-gray-700 dark:bg-gray-800 dark:text-gray-200">
          {resolutionNames[typeof state.resolution === 'string' ? state.resolution : state.resolution.status]}
        </span>
      )}
    </div>
  );
}

function ReportCheck(props) {
  return (
    <span className="relative inline-flex h-5 w-5 shrink-0">
      <input
        {...props}
        type="checkbox"
        className="peer h-5 w-5 cursor-pointer appearance-none rounded border border-gray-500 bg-white checked:border-emerald-700 checked:bg-emerald-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 focus-visible:ring-offset-2 disabled:opacity-50 dark:border-gray-400 dark:bg-gray-900 dark:checked:bg-emerald-600"
      />
      <Check aria-hidden="true" size={16} className="pointer-events-none absolute left-0.5 top-0.5 hidden text-white peer-checked:block" />
    </span>
  );
}

function Snapshot({ part, state, preview, options }) {
  const content = state.content;
  const basis = state.basis;
  if (!content || !basis) return <p className={secondary}>Chưa có bản nhập.</p>;
  if (part === 'money') {
    const receiverId = content.handover?.receiverId;
    const receiverName = preview?.meta?.handoverReceiver?.fullName
      || options?.receivers?.find(person => String(person._id) === String(receiverId))?.fullName
      || receiverId;
    return (
      <div className="space-y-2 text-sm">
        <p>
          Tiền mặt: đếm {posMoney(content.countedCash)} · kỳ vọng {posMoney(basis.expectedCash)} · lệch {posMoney(content.countedCash - basis.expectedCash)}
        </p>
        <p>
          Chuyển khoản ròng: {content.bankPending ? 'Chờ sao kê' : `${posMoney(content.bankNet)} (lệch ${posMoney(content.bankNet - basis.expectedBankNet)})`} · hệ thống {posMoney(basis.expectedBankNet)}
        </p>
        {content.separateCash && <p>Quỹ riêng: Có · Chứng từ: {content.cashEvidence}</p>}
        {content.handover && (
          <p>
            Bàn giao: {posMoney(content.handover.amount)} cho {receiverName} ({content.handover.evidence}) ·{' '}
            {state.handoverAccepted ? `Đã nhận bởi ${state.handoverAccepted.actorName} lúc ${time(state.handoverAccepted.at)}` : 'Chờ người nhận xác nhận'}
          </p>
        )}
        {content.note && <p>Ghi chú: {content.note}</p>}
      </div>
    );
  }
  if (part === 'goods') {
    return (
      <div className="space-y-2 text-sm">
        <ProductSales rows={basis.sales || []} />
        {!basis.available && <p>{basis.reason}</p>}
        {basis.available && (basis.backlog > 0 || basis.exceptions > 0) && (
          <p className="text-amber-800 dark:text-amber-200">
            Tại lúc lưu có {basis.backlog} nghiệp vụ chờ ghi và {basis.exceptions} ngoại lệ tồn.
          </p>
        )}
        {basis.rows?.map(row => (
          <div key={`${row.productId}:${row.locationId}`} className={box}>
            <p className="font-semibold">{row.productName} · {row.locationName}</p>
            <p>{time(row.countedAt)} · Đếm {row.quantity} · Sổ {row.expected} · Giữ {row.reserved} · Lệch {row.difference}</p>
            {row.invalid && <p className="text-xs text-red-700 dark:text-red-300">Cảnh báo: số liệu sổ kho tại mốc đếm có bất biến âm hoặc giữ vượt tồn.</p>}
          </div>
        ))}
        {!basis.rows?.length && <p>Chưa có dòng kiểm kê.</p>}
        {content.note && <p>Ghi chú: {content.note}</p>}
      </div>
    );
  }
  if (['sales_performance', 'sale_contracts', 'pt_sessions', 'pt_revenue'].includes(part)) {
    return (
      <div className="space-y-2 text-sm">
        <PerformanceBasis part={part} basis={basis} />
        <p>{content.acknowledged ? 'Đã xác nhận đã kiểm tra số liệu tự tổng hợp.' : 'Chưa xác nhận đã kiểm tra số liệu.'}</p>
        {content.note && <p>Ghi chú: {content.note}</p>}
      </div>
    );
  }
  return (
    <div className="space-y-2 text-sm">
      {content.noDocuments && <p>Khai báo không tiếp nhận hồ sơ.</p>}
      {basis.documents?.map(doc => (
        <p key={doc._id}>
          {doc.paperCode} · {doc.customerName} · {doc.phone} · {posMoney(doc.value)} · {doc.contractId ? `Đã liên kết (${doc.contractCode || doc.contractId})` : 'Chờ nhập chính thức'}
        </p>
      ))}
      {content.note && <p>Ghi chú: {content.note}</p>}
    </div>
  );
}

function PerformanceBasis({ part, basis }) {
  const sale = basis.kind === 'sale';
  if (sale) {
    return (
      <div className="space-y-3">
        <div className={`${box} text-sm`}>
          <p>{part === 'sales_performance' ? `Doanh thu được ghi nhận theo nguồn hoa hồng: ${posMoney(basis.revenue)}` : `Hợp đồng theo người phụ trách: ${basis.contracts.length}`}</p>
          <p className={secondary}>Hoa hồng dự kiến: {posMoney(basis.commission)}. Đây là doanh thu được gắn thành tích Sale, không cộng thêm vào doanh thu cơ sở.</p>
        </div>
        {part === 'sale_contracts' && (
          <p role="status" className={basis.contractsWithoutCommission.length ? 'text-sm text-amber-800 dark:text-amber-200' : secondary}>
            {basis.contractsWithoutCommission.length
              ? `${basis.contractsWithoutCommission.length} hợp đồng chưa có nguồn hoa hồng Sale cùng mốc; cần SM kiểm tra quy tắc ghi nhận.`
              : 'Tất cả hợp đồng hiện có nguồn thành tích Sale cùng mốc.'}
          </p>
        )}
        <ReferenceRows rows={part === 'sales_performance' ? basis.commissions : basis.contracts} kind={part} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className={`${box} text-sm`}>
        <p>{part === 'pt_sessions' ? `Buổi hoàn thành: ${basis.completedSessions} · Đã hủy: ${basis.cancelledSessions}` : `Doanh thu được ghi nhận theo nguồn hoa hồng PT: ${posMoney(basis.revenue)}`}</p>
        <p className={secondary}>Hoa hồng dự kiến: {posMoney(basis.commission)}. Doanh thu này là nguồn thành tích PT, không cộng thêm vào doanh thu cơ sở.</p>
      </div>
      {part === 'pt_sessions' && (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {basis.showTracking.reason}
        </p>
      )}
      <ReferenceRows rows={part === 'pt_sessions' ? basis.sessions : basis.commissions} kind={part} />
    </div>
  );
}

function ReferenceRows({ rows, kind }) {
  return (
    <details className={box}>
      <summary className="min-h-8 cursor-pointer font-semibold">Mã tham chiếu · {rows.length}</summary>
      <div className="mt-3 space-y-2">
        {rows.map(row => (
          <div className="border-t border-border-light py-2 text-sm dark:border-border-dark" key={row.id}>
            <p className="font-medium">
              {row.customerName || row.code || 'Bản ghi hệ thống'} ·{' '}
              {kind === 'sale_contracts' ? row.code : kind === 'pt_sessions' ? (row.status === 'completed' ? 'Hoàn thành' : 'Đã hủy') : posMoney(row.baseAmount)}
            </p>
            <p className={`${secondary} break-all`}>
              Mã: {row.id} · {time(row.createdAt || row.occurredAt)}{row.contractType ? ` · ${row.contractType}` : ''}
            </p>
            {kind === 'sale_contracts' && (
              <p className={secondary}>{row.packageName} · Giá trị {posMoney(row.value)} · Đã thu {posMoney(row.collected)} · {row.paymentStatus}</p>
            )}
            {kind === 'pt_sessions' && (
              <p className={secondary}>Trừ buổi: {row.deductedSessions} · Nguồn: {row.deductionSource || '—'}</p>
            )}
          </div>
        ))}
        {!rows.length && <p className={secondary}>Chưa có nguồn dữ liệu trong khoảng ca.</p>}
      </div>
    </details>
  );
}

function ProductSales({ rows }) {
  return (
    <details className={box}>
      <summary className="min-h-8 cursor-pointer font-semibold">Sản phẩm trong đơn tạo tại ca · {rows.length}</summary>
      <p className={`${secondary} mt-3`}>
        Phân loại theo trạng thái đơn tại lúc tổng hợp. QR có thể thanh toán sau ca; đây không phải khẳng định hàng đã giao trong ca. Tồn vật lý đối chiếu riêng theo sổ và giờ đếm.
      </p>
      <div className="mt-3 space-y-3">
        {rows.map(row => (
          <div className={`${box} space-y-1 text-sm`} key={row.productId}>
            <p className="font-semibold">{row.productName}</p>
            <p>Đơn đã thanh toán: {row.paidQuantity} · Chờ thanh toán: {row.pendingQuantity} · Đã hủy: {row.cancelledQuantity}</p>
            <details>
              <summary className="min-h-8 cursor-pointer">Mã đơn tham chiếu · {row.orderIds.length}</summary>
              {row.orderIds.map(id => <p className="break-all" key={id}>{id}</p>)}
            </details>
          </div>
        ))}
        {!rows.length && <p className={secondary}>Không có sản phẩm trong đơn đã gắn ca.</p>}
      </div>
    </details>
  );
}

function MoneyFields({ form, setForm, options, basis, meta, accepted }) {
  const change = (name, value) => setForm(current => ({ ...current, [name]: value }));
  const hasCash = form.countedCash !== '' && Number.isFinite(Number(form.countedCash));
  const cashDiff = hasCash ? Number(form.countedCash) - basis.expectedCash : null;
  const hasBank = !form.bankPending && form.bankNet !== '' && Number.isFinite(Number(form.bankNet));
  const bankDiff = hasBank ? Number(form.bankNet) - basis.expectedBankNet : null;
  const overlappingShifts = meta?.overlappingShifts || [];

  return (
    <>
      <div className={`${box} space-y-2 bg-background-light dark:bg-background-dark`}>
        <p>Tiền mặt kỳ vọng: <strong>{posMoney(basis.expectedCash)}</strong></p>
        <p className={secondary}>Quỹ đầu ca {posMoney(basis.openingCash)} + tiền mặt POS {posMoney(basis.totals.cashReceived)}. Chưa bao gồm thu/chi ngoài POS; ghi rõ khoản này khi có.</p>
        <p>Chuyển khoản ròng: <strong>{posMoney(basis.expectedBankNet)}</strong></p>
        <p className={secondary}>Ngân hàng nhận {posMoney(basis.totals.bankReceived)} − hoàn đã ghi nhận {posMoney(basis.totals.bankRefunded)}. Giá trị đơn {posMoney(basis.totals.orderValue)} và xác nhận thủ công {posMoney(basis.totals.manualConfirmed)} được theo dõi riêng.</p>
      </div>

      {basis.overlappingShiftIds.length > 0 && (
        <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 space-y-1">
          <p>Có {basis.overlappingShiftIds.length} ca chồng giờ tại quầy. Tiền đếm chung quầy chưa thể đối chiếu riêng cho người trực; không tự quy chênh lệch cho nhân viên.</p>
          {overlappingShifts.length > 0 && (
            <ul className="list-disc pl-5 text-xs">
              {overlappingShifts.map(other => (
                <li key={other._id}>{other.staffName} · {time(other.openedAt)} → {other.status === 'open' ? 'Đang mở' : time(other.closedAt)}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <ReportCheck checked={Boolean(form.separateCash)} onChange={event => change('separateCash', event.target.checked)} />
        Quỹ của ca được quản lý riêng, tách khỏi ca khác
      </label>
      {form.separateCash && (
        <FormField id="cash-scope-evidence" label="Chứng từ / cách tách quỹ" required>
          <input id="cash-scope-evidence" required maxLength={2000} className={inputClassName} value={form.cashEvidence || ''} onChange={event => change('cashEvidence', event.target.value)} />
        </FormField>
      )}

      <FormField
        id="report-cash"
        label="Tiền mặt thực đếm (gồm quỹ đầu ca)"
        required
        helpText={cashDiff === null ? undefined : cashDiff === 0 ? 'Khớp tiền mặt kỳ vọng' : `Chênh lệch dự kiến: ${posMoney(cashDiff)}`}
      >
        <input id="report-cash" className={inputClassName} type="number" min="0" step="1" required value={form.countedCash} onChange={event => change('countedCash', event.target.value)} />
      </FormField>

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <ReportCheck checked={form.bankPending} onChange={event => change('bankPending', event.target.checked)} />
        Chưa có đủ sao kê để xác minh chuyển khoản
      </label>
      {!form.bankPending && (
        <FormField
          id="report-bank"
          label="Chuyển khoản ròng xác minh trên sao kê"
          required
          helpText={bankDiff === null ? 'Tiền vào trừ tiền hoàn thuộc ca; có thể âm.' : bankDiff === 0 ? 'Khớp chuyển khoản hệ thống' : `Chênh lệch chuyển khoản dự kiến: ${posMoney(bankDiff)}`}
        >
          <input id="report-bank" className={inputClassName} type="number" step="1" required value={form.bankNet} onChange={event => change('bankNet', event.target.value)} />
        </FormField>
      )}

      <label className="flex min-h-11 items-center gap-3 text-sm">
        <ReportCheck
          checked={Boolean(form.handover)}
          disabled={accepted}
          onChange={event => change('handover', event.target.checked ? { amount: '', receiverId: '', evidence: '' } : null)}
        />
        Có bàn giao tiền mặt
      </label>
      {form.handover && (
        <div className={`${box} grid gap-3 sm:grid-cols-2`}>
          <FormField id="handover-amount" label="Số tiền bàn giao" required>
            <input id="handover-amount" className={inputClassName} type="number" min="0" step="1" required disabled={accepted} value={form.handover.amount} onChange={event => change('handover', { ...form.handover, amount: event.target.value })} />
          </FormField>
          <FormField id="handover-receiver" label="Người nhận" required>
            <select id="handover-receiver" required disabled={accepted} className={inputClassName} value={form.handover.receiverId} onChange={event => change('handover', { ...form.handover, receiverId: event.target.value })}>
              <option value="">Chọn người nhận</option>
              {options.receivers.map(person => (
                <option key={person._id} value={person._id}>{person.fullName} · {person.role}</option>
              ))}
            </select>
          </FormField>
          <FormField id="handover-evidence" label="Chứng từ bàn giao" required className="sm:col-span-2">
            <input id="handover-evidence" required disabled={accepted} maxLength={2000} className={inputClassName} value={form.handover.evidence} onChange={event => change('handover', { ...form.handover, evidence: event.target.value })} />
          </FormField>
          <p className={`${secondary} sm:col-span-2`}>Chỉ người nhận được chỉ định xác nhận đã nhận tiền. Lưu/gửi báo cáo không tự xác nhận bàn giao.</p>
        </div>
      )}
    </>
  );
}

function GoodsFields({ form, setForm, options, basis }) {
  const change = (index, name, value) => setForm(current => ({
    ...current,
    counts: current.counts.map((row, i) => (i === index ? { ...row, [name]: value } : row)),
  }));
  const defaultLocationId = options.locations.length === 1 ? options.locations[0]._id : '';

  return (
    <div className="space-y-3">
      <p className={secondary}>
        Đối chiếu tồn vật lý theo từng sản phẩm/vị trí tại đúng giờ đếm, kể cả biến động sau kết ca. Hàng QR đang giữ vẫn thuộc tồn vật lý. Chỉ xác nhận phạm vi các dòng đã đếm. Tồn tại vị trí dùng chung không tự quy thành trách nhiệm bồi hoàn của chủ ca.
      </p>
      {!basis.available && (
        <p role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          {basis.reason}
        </p>
      )}
      {basis.available && (basis.backlog > 0 || basis.exceptions > 0) && (
        <p role="status" className="text-sm text-amber-800 dark:text-amber-200">
          Sổ đang có {basis.backlog} nghiệp vụ chờ ghi và {basis.exceptions} ngoại lệ tồn. Chưa kết luận khớp.
        </p>
      )}
      {form.counts.map((row, index) => (
        <div className={`${box} grid gap-3 sm:grid-cols-2`} key={index}>
          <FormField id={`count-product-${index}`} label={`Sản phẩm dòng ${index + 1}`} required>
            <select id={`count-product-${index}`} required className={inputClassName} value={row.productId} onChange={event => change(index, 'productId', event.target.value)}>
              <option value="">Chọn sản phẩm</option>
              {options.products.map(product => (
                <option key={product._id} value={product._id}>
                  {product.name}{product.isActive === false ? ' (Ngừng bán)' : ''}
                </option>
              ))}
            </select>
          </FormField>
          <FormField id={`count-location-${index}`} label="Vị trí kho" required>
            <select id={`count-location-${index}`} required className={inputClassName} value={row.locationId} onChange={event => change(index, 'locationId', event.target.value)}>
              <option value="">Chọn vị trí</option>
              {options.locations.map(location => (
                <option key={location._id} value={location._id}>{location.name} · {location.code}</option>
              ))}
            </select>
          </FormField>
          <FormField id={`count-time-${index}`} label="Giờ đếm (UTC+7)" required>
            <input id={`count-time-${index}`} type="datetime-local" step="1" required className={inputClassName} value={row.countedAt} onChange={event => change(index, 'countedAt', event.target.value)} />
          </FormField>
          <FormField id={`count-quantity-${index}`} label="Số lượng thực đếm" required>
            <input id={`count-quantity-${index}`} type="number" min="0" step="1" required className={inputClassName} value={row.quantity} onChange={event => change(index, 'quantity', event.target.value)} />
          </FormField>
          <div className="sm:col-span-2">
            <Button variant="ghost" onClick={() => setForm(current => ({ ...current, counts: current.counts.filter((_, i) => i !== index) }))}>
              Bỏ dòng {index + 1}
            </Button>
          </div>
        </div>
      ))}
      <Button
        variant="secondary"
        disabled={!basis.available || form.counts.length >= 100}
        onClick={() => setForm(current => ({
          ...current,
          counts: [...current.counts, { productId: '', locationId: defaultLocationId, countedAt: toVietnamDatetimeInput(new Date()), quantity: '' }],
        }))}
      >
        Thêm dòng kiểm kê
      </Button>
    </div>
  );
}

function Editor({ part, state, preview, options, send, busy }) {
  const performance = ['sales_performance', 'sale_contracts', 'pt_sessions', 'pt_revenue'].includes(part);
  const [form, setForm] = useState(() => (
    state.content
      ? { ...state.content, ...(part === 'goods' ? { counts: state.content.counts.map(row => ({ ...row, countedAt: toVietnamDatetimeInput(row.countedAt) })) } : {}) }
      : part === 'money'
        ? { countedCash: '', bankPending: true, bankNet: '', note: '', handover: null, separateCash: false, cashEvidence: '' }
        : part === 'goods'
          ? { counts: [], note: '' }
          : performance
            ? { acknowledged: false, note: '' }
            : { noDocuments: false, note: '' }
  ));
  const [reason, setReason] = useState('');

  return (
    <form
      className="space-y-4"
      onSubmit={event => {
        event.preventDefault();
        const content = { ...form };
        if (part === 'money') {
          content.countedCash = Number(form.countedCash);
          content.bankNet = form.bankPending ? null : Number(form.bankNet);
          if (form.handover) content.handover = { ...form.handover, amount: Number(form.handover.amount) };
        }
        if (part === 'goods') {
          content.counts = form.counts.map(row => ({
            ...row,
            quantity: Number(row.quantity),
            countedAt: normalizeCountedAtIso(row.countedAt),
          }));
        }
        send({ action: event.nativeEvent.submitter?.value || 'submit', section: part, content, reason });
      }}
    >
      {part === 'money' && <MoneyFields form={form} setForm={setForm} options={options} basis={preview.basis} meta={preview.meta} accepted={Boolean(state.handoverAccepted)} />}
      {part === 'goods' && <GoodsFields form={form} setForm={setForm} options={options} basis={preview.basis} />}
      {part === 'documents' && (
        <label className="flex min-h-11 items-center gap-3 text-sm">
          <ReportCheck checked={form.noDocuments} onChange={event => setForm({ ...form, noDocuments: event.target.checked })} />
          Ca này không tiếp nhận hồ sơ hợp đồng
        </label>
      )}
      {performance && (
        <>
          <PerformanceBasis part={part} basis={preview.basis} />
          <label className="flex min-h-11 items-center gap-3 text-sm">
            <ReportCheck checked={form.acknowledged} onChange={event => setForm({ ...form, acknowledged: event.target.checked })} />
            Tôi đã kiểm tra các bản ghi và mã tham chiếu ở trên
          </label>
        </>
      )}
      <FormField id={`report-note-${part}`} label="Giải trình / phần còn thiếu">
        <textarea id={`report-note-${part}`} className={inputClassName} maxLength={2000} rows={3} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} />
      </FormField>
      {state.status === 'needs_changes' && (
        <FormField id={`report-reason-${part}`} label="Lý do bổ sung" required>
          <input id={`report-reason-${part}`} required className={inputClassName} value={reason} maxLength={2000} onChange={event => setReason(event.target.value)} />
        </FormField>
      )}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" name="intent" value="save" variant="secondary" loading={busy}>Lưu nháp</Button>
        <Button type="submit" name="intent" value="submit" loading={busy} disabled={performance && !form.acknowledged}>Gửi phần {partNames[part]}</Button>
      </div>
    </form>
  );
}

function Review({ part, state, send, busy, stale }) {
  const [action, setAction] = useState(state.status === 'confirmed' ? 'request_changes' : 'confirm');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [outcome, setOutcome] = useState('explained');

  const choices = state.status === 'confirmed' ? ['request_changes'] : ['confirm', 'request_changes'];
  if (state.comparison === 'difference' && state.resolution?.status !== 'resolved') {
    if (state.resolution?.status !== 'investigating') choices.push('start_resolution');
    choices.push('resolve');
  }

  const confirmBlockedReason = action === 'confirm'
    ? stale
      ? 'Nguồn dữ liệu đã thay đổi sau bản gửi; hãy yêu cầu bổ sung để nhân viên xác nhận lại trước khi duyệt.'
      : part === 'money' && state.content?.bankPending
        ? 'Chưa thể xác nhận khi phần chuyển khoản đang đánh dấu chưa đủ sao kê.'
        : state.comparison === 'pending'
          ? 'Chưa đủ dữ liệu đối chiếu để xác nhận phần này.'
          : null
    : action !== 'request_changes' && stale
      ? 'Nguồn dữ liệu đã thay đổi sau bản gửi; hãy yêu cầu bổ sung trước khi xử lý.'
      : null;

  return (
    <form className={`${box} space-y-3`} onSubmit={event => { event.preventDefault(); send({ section: part, action, reason, evidence, outcome }); }}>
      <h3 className="font-semibold">Duyệt phần {partNames[part]}</h3>
      <p className={secondary}>Xác nhận báo cáo không có nghĩa số liệu đã khớp. Kết quả xử lý không tự trừ lương, chuyển tiền hoặc sửa kho.</p>
      <FormField id={`review-action-${part}`} label="Thao tác">
        <select id={`review-action-${part}`} className={inputClassName} value={action} onChange={event => setAction(event.target.value)}>
          {choices.map(item => <option key={item} value={item}>{actionNames[item]}</option>)}
        </select>
      </FormField>
      {action === 'resolve' && (
        <FormField id={`review-outcome-${part}`} label="Kết quả xử lý">
          <select id={`review-outcome-${part}`} className={inputClassName} value={outcome} onChange={event => setOutcome(event.target.value)}>
            {Object.entries(outcomeNames).map(([value, name]) => <option value={value} key={value}>{name}</option>)}
          </select>
        </FormField>
      )}
      <FormField id={`review-reason-${part}`} label="Nhận xét / lý do" required>
        <textarea id={`review-reason-${part}`} required maxLength={2000} className={inputClassName} value={reason} onChange={event => setReason(event.target.value)} />
      </FormField>
      <FormField id={`review-evidence-${part}`} label="Chứng từ xử lý" required={action === 'resolve'}>
        <input id={`review-evidence-${part}`} required={action === 'resolve'} maxLength={2000} className={inputClassName} value={evidence} onChange={event => setEvidence(event.target.value)} />
      </FormField>
      {confirmBlockedReason && <p role="status" className="text-sm text-amber-800 dark:text-amber-200">{confirmBlockedReason}</p>}
      <Button type="submit" loading={busy} disabled={Boolean(confirmBlockedReason)}>Lưu thao tác duyệt</Button>
    </form>
  );
}

function DocumentForm({ shiftId, refresh, document }) {
  const empty = { paperCode: '', customerName: '', phone: '', value: '', collected: '', evidence: '', note: '' };
  const [form, setForm] = useState(document ? {
    paperCode: document.paperCode || '',
    customerName: document.customerName || '',
    phone: document.phone || '',
    value: document.value ?? '',
    collected: document.collected ?? '',
    evidence: document.evidence || '',
    note: document.note || '',
    reason: '',
  } : empty);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [operationKey, setKey] = useState(() => crypto.randomUUID());

  return (
    <details className={box}>
      <summary className="min-h-8 cursor-pointer font-semibold">{document ? 'Bổ sung hồ sơ (giữ lịch sử)' : 'Thêm hồ sơ đã tiếp nhận'}</summary>
      <form
        className="mt-4 grid gap-3 sm:grid-cols-2"
        onSubmit={async event => {
          event.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api.post(document ? `${base}/documents/${document._id}/amend` : `${base}/${shiftId}/documents`, {
              ...form,
              value: Number(form.value),
              collected: Number(form.collected),
              expectedVersion: document?.version,
              operationKey,
            });
            if (!document) setForm(empty);
            setKey(crypto.randomUUID());
            await refresh();
            toast.success(document ? 'Đã bổ sung hồ sơ' : 'Đã tạo phiếu chờ nhập');
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {[
          ['paperCode', 'Mã hồ sơ giấy'],
          ['customerName', 'Tên khách hàng'],
          ['phone', 'Điện thoại khách'],
          ['value', 'Giá trị hợp đồng'],
          ['collected', 'Khoản đã thu'],
          ['evidence', 'Ảnh / mã chứng từ hồ sơ'],
        ].map(([name, label]) => (
          <FormField key={name} id={`document-${name}-${document?._id || 'new'}`} label={label} required>
            <input
              id={`document-${name}-${document?._id || 'new'}`}
              required
              className={inputClassName}
              maxLength={name === 'evidence' ? 2000 : 100}
              type={['value', 'collected'].includes(name) ? 'number' : 'text'}
              min={['value', 'collected'].includes(name) ? '0' : undefined}
              step={['value', 'collected'].includes(name) ? '1' : undefined}
              value={form[name]}
              onChange={event => setForm({ ...form, [name]: event.target.value })}
            />
          </FormField>
        ))}
        <FormField id={`document-note-${document?._id || 'new'}`} label="Ghi chú hồ sơ" className="sm:col-span-2">
          <textarea id={`document-note-${document?._id || 'new'}`} className={inputClassName} maxLength={2000} value={form.note} onChange={event => setForm({ ...form, note: event.target.value })} />
        </FormField>
        {document && (
          <FormField id={`document-amend-reason-${document._id}`} label="Lý do bổ sung hồ sơ" required className="sm:col-span-2">
            <input id={`document-amend-reason-${document._id}`} required maxLength={2000} className={inputClassName} value={form.reason} onChange={event => setForm({ ...form, reason: event.target.value })} />
          </FormField>
        )}
        <p className={`${secondary} sm:col-span-2`}>Phiếu có mã tạm duy nhất; chưa phải hợp đồng chính thức và không tự ghi doanh thu/tiền thu.</p>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300 sm:col-span-2">{error}</p>}
        <div className="sm:col-span-2">
          <Button type="submit" loading={busy}>{document ? 'Lưu bổ sung hồ sơ' : 'Lưu phiếu chờ nhập'}</Button>
        </div>
      </form>
    </details>
  );
}

function LinkContract({ document, contracts, refresh }) {
  const [contractId, setContract] = useState('');
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [operationKey] = useState(() => crypto.randomUUID());
  const linkable = filterLinkableContracts(contracts, document);

  return (
    <details className="mt-3">
      <summary className="min-h-8 cursor-pointer font-medium">Liên kết hợp đồng đã nhập</summary>
      <form
        className="mt-3 space-y-3"
        onSubmit={async event => {
          event.preventDefault();
          setBusy(true);
          setError('');
          try {
            await api.post(`${base}/documents/${document._id}/link`, {
              contractId,
              reason,
              evidence,
              expectedVersion: document.version,
              operationKey,
            });
            await refresh();
            toast.success('Đã liên kết hợp đồng');
          } catch (err) {
            setError(message(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <FormField id={`contract-${document._id}`} label="Hợp đồng chính thức" required>
          <select id={`contract-${document._id}`} required className={inputClassName} value={contractId} onChange={event => setContract(event.target.value)}>
            <option value="">Chọn hợp đồng cùng khách/giá trị</option>
            {linkable.map(contract => (
              <option key={contract._id} value={contract._id}>
                {contract.contractCode} · {contract.packageName} · {posMoney(contract.price)}
              </option>
            ))}
          </select>
        </FormField>
        {!linkable.length && (
          <p className={secondary}>Chưa có hợp đồng chính thức nào cùng SĐT và giá trị chưa liên kết; hãy tạo/kiểm tra hợp đồng ở Hồ sơ hội viên trước.</p>
        )}
        <FormField id={`contract-reason-${document._id}`} label="Lý do liên kết" required>
          <input id={`contract-reason-${document._id}`} required className={inputClassName} maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} />
        </FormField>
        <FormField id={`contract-evidence-${document._id}`} label="Chứng từ đối chiếu" required>
          <input id={`contract-evidence-${document._id}`} required className={inputClassName} maxLength={2000} value={evidence} onChange={event => setEvidence(event.target.value)} />
        </FormField>
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
        <Button type="submit" loading={busy} disabled={!linkable.length}>Liên kết hồ sơ</Button>
      </form>
    </details>
  );
}

function HandoverAcceptance({ send, busy }) {
  const [reason, setReason] = useState('');
  const [evidence, setEvidence] = useState('');
  return (
    <form className={`${box} space-y-3`} onSubmit={event => { event.preventDefault(); send({ section: 'money', action: 'accept_handover', reason, evidence }); }}>
      <h3 className="font-semibold">Xác nhận đã nhận tiền bàn giao</h3>
      <FormField id="accept-reason" label="Xác nhận số tiền / nhận xét" required>
        <input id="accept-reason" className={inputClassName} required maxLength={2000} value={reason} onChange={event => setReason(event.target.value)} />
      </FormField>
      <FormField id="accept-evidence" label="Chứng từ nhận bàn giao" required>
        <input id="accept-evidence" className={inputClassName} required maxLength={2000} value={evidence} onChange={event => setEvidence(event.target.value)} />
      </FormField>
      <Button type="submit" loading={busy}>Xác nhận đã nhận tiền</Button>
    </form>
  );
}

function describeMismatch(doc) {
  if (!doc.official) return 'Không tìm thấy hợp đồng chính thức (có thể đã bị xóa).';
  if (doc.official.customerDeleted) return 'Hồ sơ hội viên đã bị xóa.';
  if (!doc.official.contractCode || doc.official.contractCode === 'HĐ-CŨ') return 'Hợp đồng thiếu mã chính thức.';
  const reasons = [];
  if (normalizePhoneDigits(doc.official.phone) !== normalizePhoneDigits(doc.phone)) reasons.push(`SĐT lệch (${doc.official.phone || 'trống'})`);
  if (doc.official.value !== doc.value) reasons.push(`giá trị lệch (${posMoney(doc.official.value)})`);
  return reasons.length ? `Thông tin không còn khớp: ${reasons.join(', ')}.` : 'Thông tin hợp đồng/khách đã thay đổi.';
}

export default function ShiftReportDetail({ shiftId, onClose }) {
  const { user } = useAuth();
  const cache = useQueryClient();
  const scope = [user?._id || user?.id, user?.activeBranch];
  const [part, setPart] = useState('money');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const query = useQuery({ queryKey: ['shiftReports', ...scope, shiftId], queryFn: async () => (await api.get(`${base}/${shiftId}`)).data });
  const options = useQuery({ queryKey: ['shiftReportOptions', ...scope], queryFn: async () => (await api.get(`${base}/options`)).data });
  const contracts = useQuery({
    queryKey: ['shiftReportContracts', ...scope, shiftId],
    enabled: user?.role === 'admin' && part === 'documents',
    queryFn: async () => (await api.get(`${base}/${shiftId}/contracts`)).data.contracts,
  });

  const refresh = async () => {
    await cache.invalidateQueries({ queryKey: ['shiftReports'] });
    await cache.invalidateQueries({ queryKey: ['shiftReportContracts'] });
  };
  const send = async body => {
    setBusy(true);
    setError('');
    try {
      await api.post(`${base}/${shiftId}/actions`, {
        ...body,
        expectedVersion: query.data.report.version,
        operationKey: crypto.randomUUID(),
      });
      await refresh();
      toast.success('Đã lưu phiên bản báo cáo');
    } catch (err) {
      setError(message(err));
    } finally {
      setBusy(false);
    }
  };

  const data = query.data;
  const currentPart = data?.report.sections[part] ? part : Object.keys(data?.report.sections || {})[0];
  const state = currentPart ? data?.report.sections[currentPart] : null;
  const preview = currentPart ? data?.previews[currentPart] : null;
  const editable = data?.canEdit && ['draft', 'needs_changes'].includes(state?.status);
  const roleTitle = SHIFT_REPORT_ROLE_LABELS[data?.shift.staffRole] || 'nhân sự';
  const roleDescription = data?.shift.staffRole === 'sale'
    ? 'Nguồn thành tích Sale được tự tổng hợp theo hoa hồng/hợp đồng; không cộng lại doanh thu cơ sở.'
    : data?.shift.staffRole === 'pt'
      ? 'Buổi tập và nguồn thành tích PT được tự tổng hợp. Show PT chưa có nguồn dữ liệu riêng để xác nhận.'
      : 'Mỗi phần có người xác nhận riêng; số liệu gửi được giữ lịch sử.';

  const handlePrint = () => {
    if (!data) return;
    const printWindow = window.open('', '_blank', 'width=900,height=700');
    if (!printWindow) {
      toast.error('Trình duyệt đang chặn cửa sổ in; vui lòng cho phép popup.');
      return;
    }
    printWindow.document.open();
    printWindow.document.write(buildShiftReportPrintHtml({ shift: data.shift, report: data.report, previews: data.previews }));
    printWindow.document.close();
    printWindow.focus();
    printWindow.print();
  };

  return (
    <BaseModal
      onClose={onClose}
      title={`Báo cáo cuối ca ${roleTitle}`}
      subtitle={data ? `${data.shift.staffName}${data.shift.counterName ? ` · ${data.shift.counterName}` : ''} · Ngày nghiệp vụ ${data.shift.businessDate} · Bản ${data.report.version}` : 'Đang tải báo cáo…'}
      maxWidth="max-w-6xl"
      wrapHeader
      headerClassName="bg-emerald-700"
    >
      <div className="space-y-5 text-text-light dark:text-text-dark [&_label>span]:text-red-700 dark:[&_label>span]:text-red-300">
        {(query.isPending || options.isPending) && <p role="status">Đang tải dữ liệu ca…</p>}
        {(query.isError || options.isError) && (
          <div role="alert" className="space-y-3">
            <p>{message(query.error || options.error)}</p>
            <Button variant="secondary" onClick={() => { query.refetch(); options.refetch(); }}>Thử tải lại</Button>
          </div>
        )}
        {data && options.data && (!state || !preview) && (
          <p role="alert" className="text-sm text-red-700 dark:text-red-300">Bạn không có phần báo cáo nào được phép xem trong ca này.</p>
        )}
        {data && options.data && state && preview && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className={secondary}>Ca {time(data.shift.openedAt)} – {time(data.shift.closedAt)}. {roleDescription}</p>
              <Button variant="secondary" size="sm" icon={Printer} onClick={handlePrint}>In biên bản ca</Button>
            </div>

            <div role="tablist" aria-label="Phần báo cáo" className="flex gap-2 overflow-auto border-b border-border-light dark:border-border-dark">
              {Object.keys(data.report.sections).map(item => (
                <button
                  key={item}
                  type="button"
                  role="tab"
                  aria-selected={currentPart === item}
                  className={`min-h-11 whitespace-nowrap border-b-2 px-4 text-sm font-semibold ${currentPart === item ? 'border-emerald-500 text-emerald-700 dark:text-emerald-300' : 'border-transparent text-text-secondary-light dark:text-text-secondary-dark'}`}
                  onClick={() => { setPart(item); setError(''); }}
                >
                  {partNames[item]}
                </button>
              ))}
            </div>

            <ReportState state={state} />
            {state.returnReason && <p className="text-sm text-amber-800 dark:text-amber-200">Yêu cầu bổ sung: {state.returnReason}</p>}
            {preview.stale && (
              <div role="status" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                {editable
                  ? 'Nguồn đã thay đổi so với bản lưu. Lưu hoặc gửi lại sẽ lấy nguồn hiện tại và giữ bản cũ trong lịch sử.'
                  : 'Nguồn dữ liệu đã thay đổi sau bản lưu. Bản gửi vẫn được giữ nguyên; quản lý cần yêu cầu bổ sung trước khi xác nhận theo số liệu mới.'}
              </div>
            )}

            {state.content && (
              <section className={`${box} space-y-3`}>
                <h3 className="font-semibold">Số liệu trong bản đã lưu</h3>
                <Snapshot part={currentPart} state={state} preview={preview} options={options.data} />
                {state.resolution?.status === 'investigating' && (
                  <p className="text-sm text-amber-800 dark:text-amber-200">
                    Đang xác minh chênh lệch: {state.resolution.reason} · {time(state.resolution.at)}
                  </p>
                )}
                {state.resolution?.status === 'resolved' && (
                  <p className={secondary}>
                    Kết quả: {outcomeNames[state.resolution.outcome]} · {state.resolution.reason} · {state.resolution.evidence}
                  </p>
                )}
              </section>
            )}

            {currentPart === 'goods' && (!state.content || preview.stale) && <ProductSales rows={preview.basis.sales || []} />}

            {currentPart === 'documents' && (
              <div className="space-y-3">
                <h3 className="font-semibold">Hồ sơ tiếp nhận hiện tại · {preview.basis.documents.length}</h3>
                {!preview.basis.documents.length && <p className={secondary}>Chưa ghi nhận hồ sơ trong ca.</p>}
                {preview.basis.documents.map(doc => (
                  <div key={doc._id} className={`${box} space-y-1 text-sm`}>
                    <p className="font-semibold">{doc.paperCode} · {doc.customerName}</p>
                    <p>{doc.phone} · Giá trị {posMoney(doc.value)} · Đã thu theo khai báo {posMoney(doc.collected)}</p>
                    <p className={`${secondary} break-all`}>{doc.tempCode}</p>
                    <p className="break-words">Chứng từ: {doc.evidence}</p>
                    <p>{doc.contractId ? `Đã liên kết hợp đồng chính thức · ${doc.contractCode || doc.contractId}` : 'Chờ Admin nhập/liên kết hợp đồng'}</p>
                    {editable && !doc.contractId && <DocumentForm key={`${doc._id}:${doc.version}`} shiftId={shiftId} refresh={refresh} document={doc} />}
                    {doc.contractId && doc.linkValid === false && (
                      <p role="status" className="text-amber-800 dark:text-amber-200">{describeMismatch(doc)} Cần Admin kiểm tra lại.</p>
                    )}
                    {user.role === 'admin' && !doc.contractId && <LinkContract document={doc} contracts={contracts.data || []} refresh={refresh} />}
                  </div>
                ))}
                {contracts.isError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{message(contracts.error)}</p>}
                {editable && <DocumentForm shiftId={shiftId} refresh={refresh} />}
              </div>
            )}

            {editable && <Editor key={`${currentPart}:${data.report.version}`} part={currentPart} state={state} preview={preview} options={options.data} send={send} busy={busy} />}
            {!data.canEdit && data.reviewParts.includes(currentPart) && ['submitted', 'confirmed'].includes(state.status) && (
              <Review key={`${currentPart}:${data.report.version}`} part={currentPart} state={state} send={send} busy={busy} stale={preview.stale} />
            )}
            {currentPart === 'money' && !state.handoverAccepted && String(state.content?.handover?.receiverId) === String(user._id || user.id) && ['submitted', 'confirmed'].includes(state.status) && (
              <HandoverAcceptance send={send} busy={busy} />
            )}

            {currentPart === 'money' && (
              <details className={box}>
                <summary className="min-h-8 cursor-pointer font-semibold">Nguồn giao dịch hiện tại · {preview.basis.sources.length}</summary>
                <div className="mt-3 space-y-2">
                  {preview.basis.sources.map(source => (
                    <div className="border-t border-border-light py-2 text-sm dark:border-border-dark" key={source._id}>
                      <p>{eventNames[source.type]} · {posMoney(source.amount)} · {time(source.occurredAt)}</p>
                      <p className={`${secondary} break-all`}>Đơn: {source.orderId || '—'} · Mã nguồn: {source.sourceKey}</p>
                    </div>
                  ))}
                  {!preview.basis.sources.length && <p className={secondary}>Không có giao dịch đã gắn ca.</p>}
                </div>
              </details>
            )}

            {currentPart === 'documents' && (
              <details className={box}>
                <summary className="min-h-8 cursor-pointer font-semibold">Lịch sử hồ sơ · {data.documentHistory.length} lần gần nhất</summary>
                <div className="mt-3 space-y-3">
                  {data.documentHistory.map(entry => (
                    <div key={entry._id} className={`${box} space-y-1 text-sm`}>
                      <p>{entry.action === 'link' ? 'Liên kết hợp đồng' : 'Bổ sung hồ sơ'} · {entry.actorName} · {time(entry.createdAt)}</p>
                      <p>{entry.reason}</p>
                      {entry.evidence && <p>Chứng từ: {entry.evidence}</p>}
                      {entry.before && (
                        <>
                          <p>Trước: {entry.before.paperCode} · {entry.before.customerName} · {entry.before.phone} · {posMoney(entry.before.value)} · Thu {posMoney(entry.before.collected)}</p>
                          <p>Sau: {entry.after.paperCode} · {entry.after.customerName} · {entry.after.phone} · {posMoney(entry.after.value)} · Thu {posMoney(entry.after.collected)}</p>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              </details>
            )}

            {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}

            <details className={box}>
              <summary className="min-h-8 cursor-pointer font-semibold">Lịch sử phiên bản · {data.history.length} lần gần nhất</summary>
              <div className="mt-3 space-y-3">
                {data.history.map(entry => (
                  <details className={box} key={entry._id}>
                    <summary className="cursor-pointer text-sm">
                      Bản {entry.version} · {partNames[entry.section]} · {actionNames[entry.action]} · {entry.actorName} · {time(entry.createdAt)}
                    </summary>
                    <div className="mt-3 space-y-3">
                      <p className={secondary}>{entry.reason || 'Không có ghi chú thêm'}{entry.evidence ? ` · ${entry.evidence}` : ''}</p>
                      <ReportState state={entry.snapshot.sections[entry.section]} />
                      <Snapshot part={entry.section} state={entry.snapshot.sections[entry.section]} preview={entry.section === currentPart ? preview : null} options={options.data} />
                    </div>
                  </details>
                ))}
                {!data.history.length && <p className={secondary}>Chưa có phiên bản đã lưu.</p>}
              </div>
            </details>
          </>
        )}
      </div>
    </BaseModal>
  );
}
