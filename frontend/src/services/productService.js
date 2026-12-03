import api from './api';
import { readAllPages } from './paginatedList';

export const productService = {
  getAll: async (search = '') => {
    return readAllPages(async (page, limit) => {
      const res = await api.get('/products', { params: { search, page, limit } });
      return { items: res.data, totalPages: Number(res.headers['x-total-pages'] ?? 1) };
    });
  },
  create: async (data) => {
    const res = await api.post('/products', data);
    return res.data;
  },
  update: async (id, data) => {
    const res = await api.put(`/products/${id}`, data);
    return res.data;
  },
  delete: async (id) => {
    const res = await api.delete(`/products/${id}`);
    return res.data;
  }
};

export const inventoryService = {
  importGoods: async (data, operationKey) => {
    const res = await api.post('/inventory/import', data, { headers: operationKey ? { "Idempotency-Key": operationKey } : {} });
    return res.data;
  },
  getImports: async () => {
    const res = await api.get('/inventory/imports');
    return res.data;
  }
};

export const posService = {
  checkout: async (data, idempotencyKey) => {
    const res = await api.post('/pos/checkout', data, { headers: idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {} });
    return res.data;
  },
  getSales: async (params = {}) => {
    const res = await api.get('/pos/sales', { params });
    return res.data;
  },
  getOrderStatus: async (id) => {
    const res = await api.get(`/pos/order-status/${id}`);
    return res.data;
  },
  confirmPayment: async (id) => {
    const res = await api.patch(`/pos/orders/${id}/confirm`);
    return res.data;
  },
  cancelOrder: async (id) => {
    const res = await api.patch(`/pos/orders/${id}/cancel`);
    return res.data;
  }
};



