import { act, renderHook } from '@testing-library/react';

import {
  createAlertNotification,
  resetNotificationStore,
  useNotifications,
} from '../../../src/renderer/hooks/useNotifications';

const KEY = 'recordscrobbles.notifications';
const getItem = localStorage.getItem as jest.Mock;
const setItem = localStorage.setItem as jest.Mock;

const saved = (titles: string[]) =>
  JSON.stringify({
    schemaVersion: 1,
    notifications: titles.map((title, i) => ({
      id: `n${i}`,
      type: 'info',
      title,
      message: '',
      timestamp: i,
      read: false,
    })),
  });

describe('useNotifications', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getItem.mockReturnValue(null);
    resetNotificationStore();
  });

  it('shows a notification added anywhere in the bell straight away', () => {
    const bell = renderHook(() => useNotifications());
    const page = renderHook(() => useNotifications());

    act(() => {
      page.result.current.addNotification(
        createAlertNotification('Exhibit A is out on vinyl', 'YK Records LP')
      );
    });

    expect(bell.result.current.notifications.map(n => n.title)).toEqual([
      'Exhibit A is out on vinyl',
    ]);
    expect(bell.result.current.unreadCount).toBe(1);
  });

  it('keeps notifications added elsewhere when the bell marks one read', () => {
    const bell = renderHook(() => useNotifications());
    const page = renderHook(() => useNotifications());
    let first = '';
    act(() => {
      first = page.result.current.addNotification(
        createAlertNotification('First', '')
      );
    });
    act(() => {
      page.result.current.addNotification(
        createAlertNotification('Second', '')
      );
    });

    act(() => bell.result.current.markAsRead(first));

    expect(
      page.result.current.notifications.map(n => [n.title, n.read])
    ).toEqual([
      ['Second', false],
      ['First', true],
    ]);
  });

  it('adds a notification with a key once', () => {
    const { result } = renderHook(() => useNotifications());
    const arrival = {
      ...createAlertNotification('Exhibit A is out on vinyl', ''),
      key: 'vinyl-arrival:136542',
    };
    let first = '';
    let again = '';

    act(() => {
      first = result.current.addNotification(arrival);
    });
    act(() => {
      again = result.current.addNotification(arrival);
    });

    expect(result.current.notifications).toHaveLength(1);
    expect(again).toBe(first);
  });

  it('loads saved notifications and saves every change', () => {
    getItem.mockReturnValue(saved(['Saved']));

    const { result } = renderHook(() => useNotifications());
    expect(result.current.notifications.map(n => n.title)).toEqual(['Saved']);

    act(() => {
      result.current.addNotification(createAlertNotification('New', ''));
    });

    const [key, value] = setItem.mock.calls[setItem.mock.calls.length - 1];
    expect(key).toBe(KEY);
    expect(
      JSON.parse(value).notifications.map((n: { title: string }) => n.title)
    ).toEqual(['New', 'Saved']);
  });

  it('follows changes made in another browser tab', () => {
    const { result } = renderHook(() => useNotifications());

    getItem.mockReturnValue(saved(['From another tab']));
    act(() => {
      window.dispatchEvent(Object.assign(new Event('storage'), { key: KEY }));
    });

    expect(result.current.notifications.map(n => n.title)).toEqual([
      'From another tab',
    ]);
  });
});
