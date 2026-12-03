export const posDate = value => new Date(new Date(value).getTime() + 7 * 3600000).toISOString().slice(0, 10);
export const posTime = value => value ? new Date(value).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' }) : '';
export const posDayLabel = value => String(value).split('-').reverse().join('/');
export const posMoney = value => Number(value || 0).toLocaleString('vi-VN');
export const posOrderCode = order => order.code || order.invoiceCode || `XBH${String(order._id).slice(-8).toUpperCase()}`;
export const posQuantity = order => (order.details || []).reduce((sum, item) => sum + Number(item.quantity || 0), 0);
export const posStaffRole = role => ({ reception: 'Lễ tân', recep: 'Lễ tân', sale: 'Sale', pt: 'PT', sm: 'SM', pm: 'PM', om: 'OM', accountant: 'Kế toán', manager: 'Quản lý', admin: 'Admin' })[role] || '';
export const posProductCode = item => item.product?.code || (item.product?._id ? `SP${String(item.product._id).slice(-6).toUpperCase()}` : '—');
export const posProductName = item => item.productName || item.product?.name || 'Sản phẩm đã xóa';
export const posUnit = item => item.product?.unit || (item.product?.category === 'Đồ uống' ? 'Chai' : item.product?.category === 'Thực phẩm bổ sung' ? 'Hộp' : 'Cái');
export const posInitials = name => String(name || '?').trim().split(/\s+/).at(-1)?.[0]?.toUpperCase() || '?';
export const parseCountedCash = value => {
  const text = String(value).trim();
  if (!/^(?:\d+|\d{1,3}(?:[.,\s]\d{3})+)$/.test(text)) return null;
  const amount = Number(text.replace(/[.,\s]/g, ''));
  return Number.isSafeInteger(amount) && amount >= 0 ? amount : null;
};
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
export const posReceiptHtml = ({ order, invoice, store }) => {
  const items = invoice?.items || (order.details || []).map(item => ({ name: posProductName(item), quantity: item.quantity, price: item.sellPrice, total: item.quantity * item.sellPrice }));
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(invoice?.code || posOrderCode(order))}</title><style>@page{size:80mm auto;margin:5mm}body{font:12px Arial,sans-serif;color:#111;max-width:76mm;margin:auto}h1{font-size:16px;text-align:center}h2{font-size:14px;text-align:center}p{margin:5px 0}table{width:100%;border-collapse:collapse}td,th{padding:5px 0;border-bottom:1px dashed #ccc;text-align:left}td:last-child,th:last-child{text-align:right}.total{font-size:15px;font-weight:bold;text-align:right}</style></head><body><h1>${escapeHtml(store?.name || 'Cửa hàng')}</h1><p>${escapeHtml(store?.address || '')}</p><h2>HÓA ĐƠN BÁN HÀNG</h2><p>Mã: ${escapeHtml(invoice?.code || posOrderCode(order))}</p><p>${escapeHtml(posDayLabel(posDate(order.createdAt)))} ${escapeHtml(posTime(order.createdAt))}</p><p>Nhân viên: ${escapeHtml(order.staff?.fullName || order.staff?.username || 'Không xác định')}</p><p>Khách: ${escapeHtml(invoice?.customerName || order.customer?.name || 'Khách lẻ')}</p><table><thead><tr><th>Sản phẩm / SL × Đơn giá</th><th>Thành tiền</th></tr></thead><tbody>${items.map(item => `<tr><td>${escapeHtml(item.name)}<br>${item.quantity} × ${posMoney(item.price)}</td><td>${posMoney(item.total)}</td></tr>`).join('')}</tbody></table><p class="total">Tổng: ${posMoney(invoice?.total ?? order.totalAmount)} đ</p><p>Thanh toán: ${escapeHtml(order.paymentMethod)}</p><p style="text-align:center">Cảm ơn quý khách!</p></body></html>`;
};
