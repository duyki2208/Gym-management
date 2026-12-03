const dayExpression = { $dateToString: { date: '$createdAt', format: '%Y-%m-%d', timezone: '+07:00' } };

async function enrichOrders({ orders, Invoice }) {
  if (!orders.length) return orders;
  const invoices = await Invoice.find({ type: 'pos', referenceId: { $in: orders.map(order => order._id) } }).select('code referenceId items').lean();
  const byOrder = new Map(invoices.map(invoice => [String(invoice.referenceId), invoice]));
  return orders.map(order => {
    const invoice = byOrder.get(String(order._id));
    return { ...order, invoiceCode: invoice?.code || null, details: order.details.map((item, index) => ({ ...item, productName: invoice?.items[index]?.name || item.product?.name || 'Sản phẩm đã xóa' })) };
  });
}

async function groupedSales({ SaleOrder, Invoice, filter, page, limit }) {
  const paid = { $eq: ['$status', 'Đã thanh toán'] };
  const amountWhen = method => ({ $sum: { $cond: [{ $and: [paid, { $eq: ['$paymentMethod', method] }] }, '$totalAmount', 0] } });
  const [result] = await SaleOrder.aggregate([
    { $match: filter },
    { $group: {
      _id: dayExpression, totalOrders: { $sum: 1 },
      totalItems: { $sum: { $reduce: { input: '$details', initialValue: 0, in: { $add: ['$$value', '$$this.quantity'] } } } },
      totalPaid: { $sum: { $cond: [paid, '$totalAmount', 0] } },
      cashPaid: amountWhen('Tiền mặt'), bankPaid: amountWhen('Chuyển khoản QR'),
    } },
    { $sort: { _id: -1 } },
    { $facet: {
      days: [{ $skip: (page - 1) * limit }, { $limit: limit }],
      totals: [{ $group: { _id: null, totalDays: { $sum: 1 }, totalOrders: { $sum: '$totalOrders' }, totalPaid: { $sum: '$totalPaid' }, cashPaid: { $sum: '$cashPaid' }, bankPaid: { $sum: '$bankPaid' } } }],
    } },
  ]);
  const summary = result?.totals[0] || { totalDays: 0, totalOrders: 0, totalPaid: 0, cashPaid: 0, bankPaid: 0 };
  const groups = await Promise.all((result?.days || []).map(async day => {
    const rows = await SaleOrder.find({ $and: [filter, { $expr: { $eq: [dayExpression, day._id] } }] })
      .sort({ createdAt: -1, _id: -1 }).limit(100)
      .populate('staff', 'fullName username role').populate('customer', 'name phone')
      .populate('details.product', 'name category').lean();
    return { date: day._id, ...day, orders: await enrichOrders({ orders: rows, Invoice }), hasMore: day.totalOrders > rows.length };
  }));
  return { success: true, groups, summary: { ...summary, totalAmount: summary.totalPaid }, pagination: { page, limit, totalItems: summary.totalDays, totalPages: Math.max(1, Math.ceil(summary.totalDays / limit)) } };
}
module.exports = { groupedSales, enrichOrders };
