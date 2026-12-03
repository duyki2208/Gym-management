import api from './api';

export const notificationService = {
  hide: async (keys) => (await api.post('/notifications/hide', { keys })).data,
  markRead: async (keys) => (await api.post('/notifications/read', { keys })).data,
  getSaleSuggestions: async () => (await api.get('/notifications/sale-suggestions')).data,
  getAll: async () => (await api.get('/notifications')).data,
};
