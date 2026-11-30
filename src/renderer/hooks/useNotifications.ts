import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { AppNotification, NotificationStore } from '../../shared/types';
import { createLogger } from '../utils/logger';

const logger = createLogger('useNotifications');

const STORAGE_KEY = 'recordscrobbles.notifications';
const MAX_NOTIFICATIONS = 50;

// One list for the whole app: the bell and every page that adds to it share
// it, so a notification shows the moment it's added, and marking one read in
// the bell can't drop one a page added since
let current: AppNotification[] | null = null;
const listeners = new Set<() => void>();

function load(): AppNotification[] {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return [];
    const data = JSON.parse(stored);

    // Handle missing schemaVersion (legacy data) - stamp without modifying data
    if (typeof data.schemaVersion !== 'number') {
      data.schemaVersion = 1;
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    }

    // Future: Add client-side migrations here
    if (data.schemaVersion === 1 && Array.isArray(data.notifications)) {
      return data.notifications;
    }
  } catch (error) {
    logger.error('Failed to load notifications', error);
  }
  return [];
}

function getSnapshot(): AppNotification[] {
  if (current === null) current = load();
  return current;
}

function emit(): void {
  for (const listener of listeners) listener();
}

function update(change: (list: AppNotification[]) => AppNotification[]): void {
  current = change(getSnapshot());
  try {
    const data: NotificationStore = {
      schemaVersion: 1,
      notifications: current,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (error) {
    logger.error('Failed to save notifications', error);
  }
  emit();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Forget the loaded list, so the next read loads it again (tests) */
export function resetNotificationStore(): void {
  current = null;
  emit();
}

/**
 * Hook for managing application notifications.
 * Notifications are stored in localStorage for persistence, and shared by
 * every component (and followed across browser tabs).
 */
export function useNotifications() {
  const notifications = useSyncExternalStore(subscribe, getSnapshot);

  // Another browser tab changed the list
  useEffect(() => {
    const onStorage = (event: { key: string | null }) => {
      if (event.key !== STORAGE_KEY && event.key !== null) return;
      current = load();
      emit();
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  /**
   * Add a new notification
   */
  const addNotification = useCallback(
    (
      notification: Omit<AppNotification, 'id' | 'timestamp' | 'read'>
    ): string => {
      const already =
        notification.key !== undefined
          ? getSnapshot().find(n => n.key === notification.key)
          : undefined;
      if (already) return already.id;

      const id = `${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      const newNotification: AppNotification = {
        ...notification,
        id,
        timestamp: Date.now(),
        read: false,
      };
      // Newest first, keeping only the most recent MAX_NOTIFICATIONS
      update(list => [newNotification, ...list].slice(0, MAX_NOTIFICATIONS));
      return id;
    },
    []
  );

  /**
   * Mark a notification as read
   */
  const markAsRead = useCallback((id: string) => {
    update(list => list.map(n => (n.id === id ? { ...n, read: true } : n)));
  }, []);

  /**
   * Mark all notifications as read
   */
  const markAllAsRead = useCallback(() => {
    update(list => list.map(n => ({ ...n, read: true })));
  }, []);

  /**
   * Remove a notification
   */
  const removeNotification = useCallback((id: string) => {
    update(list => list.filter(n => n.id !== id));
  }, []);

  /**
   * Clear all notifications
   */
  const clearAll = useCallback(() => {
    update(() => []);
  }, []);

  /**
   * Get unread count
   */
  const unreadCount = notifications.filter(n => !n.read).length;

  return {
    notifications,
    unreadCount,
    addNotification,
    markAsRead,
    markAllAsRead,
    removeNotification,
    clearAll,
    isLoaded: true,
  };
}

/**
 * Convenience functions for creating notifications
 */
export const createInfoNotification = (
  title: string,
  message: string,
  action?: AppNotification['action']
): Omit<AppNotification, 'id' | 'timestamp' | 'read'> => ({
  type: 'info',
  title,
  message,
  action,
});

export const createSuccessNotification = (
  title: string,
  message: string,
  action?: AppNotification['action']
): Omit<AppNotification, 'id' | 'timestamp' | 'read'> => ({
  type: 'success',
  title,
  message,
  action,
});

export const createWarningNotification = (
  title: string,
  message: string,
  action?: AppNotification['action']
): Omit<AppNotification, 'id' | 'timestamp' | 'read'> => ({
  type: 'warning',
  title,
  message,
  action,
});

export const createAlertNotification = (
  title: string,
  message: string,
  action?: AppNotification['action']
): Omit<AppNotification, 'id' | 'timestamp' | 'read'> => ({
  type: 'alert',
  title,
  message,
  action,
});
