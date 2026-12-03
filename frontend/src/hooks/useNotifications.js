import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../context/AuthContext';
import { notificationService } from '../services/notificationService';

export function useNotifications() {
  const queryClient = useQueryClient();
  const { user, hasPermission } = useAuth();
  const enabled = Boolean(user) && hasPermission('notification.read');
  const query = useQuery({
    queryKey: ['notifications', user?._id || user?.id, user?.activeBranch, user?.role, user?.permissions],
    enabled,
    queryFn: async () => {
      const feed = await notificationService.getAll();
      if (!Array.isArray(feed?.notifications)) throw new Error('Dữ liệu thông báo không hợp lệ.');
      return [...feed.notifications].sort((left, right) =>
        Number(right.severity === 'high') - Number(left.severity === 'high'));
    },
    staleTime: 30_000,
    refetchInterval: 60_000,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => queryClient.invalidateQueries({ queryKey: ['notifications'] });
    window.addEventListener('app-data-changed', refresh);
    return () => window.removeEventListener('app-data-changed', refresh);
  }, [enabled, queryClient]);
  const notifications = enabled ? query.data || [] : [];
  const markRead = async (items) => {
    const keys = items.filter(item => item.key && !item.readAt).map(item => item.key);
    if (!keys.length) return;
    for (let i = 0; i < keys.length; i += 100) await notificationService.markRead(keys.slice(i, i + 100));
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
  const hide = async (item) => {
    await notificationService.hide([item.key]);
    await queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };
  return { ...query, enabled, hide, notifications, unreadCount: notifications.filter(item => !item.readAt).length, markRead };
}
