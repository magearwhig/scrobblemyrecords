import { act, renderHook, waitFor } from '@testing-library/react';
import React, { ReactNode } from 'react';

import { AppProvider } from '../../../src/renderer/context/AppContext';
import {
  resetNotificationStore,
  useNotifications,
} from '../../../src/renderer/hooks/useNotifications';
import {
  VINYL_ARRIVALS_FOUND_EVENT,
  VINYL_ARRIVALS_POLL_MS,
  checkVinylArrivalsNow,
  useVinylArrivals,
} from '../../../src/renderer/hooks/useVinylArrivals';
import { WishlistNewRelease } from '../../../src/shared/types';

const mockClaim = jest.fn();
const mockSeen = jest.fn();
jest.mock('../../../src/renderer/services/api', () => ({
  getApiService: () => ({
    checkVinylArrivals: mockClaim,
    markVinylArrivalsSeen: mockSeen,
  }),
}));

const wrapper = ({ children }: { children: ReactNode }) => (
  <AppProvider>{children}</AppProvider>
);

const arrival = (
  masterId: number,
  releaseId: number,
  title: string,
  format = ['LP', 'Album']
): WishlistNewRelease => ({
  id: `${masterId}-${releaseId}`,
  masterId,
  releaseId,
  title,
  artist: 'the features',
  year: 2026,
  country: 'US',
  format,
  label: 'YK Records',
  source: 'local_want',
  sourceItemId: 'x',
  detectedAt: 1,
  notified: true,
  dismissed: false,
  firstVinyl: true,
  discogsUrl: `https://www.discogs.com/release/${releaseId}`,
});

const bell = () => renderHook(() => useNotifications()).result;

describe('useVinylArrivals', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    mockClaim.mockReset();
    mockClaim.mockResolvedValue([]);
    mockSeen.mockReset();
    mockSeen.mockResolvedValue(undefined);
    (localStorage.getItem as jest.Mock).mockReturnValue(null);
    resetNotificationStore();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('puts each album that got its first vinyl in the bell', async () => {
    mockClaim.mockResolvedValueOnce([
      arrival(136542, 36962817, 'Exhibit A (Original Sweet Tea Mix)'),
      arrival(136542, 36962818, 'Exhibit A (Original Sweet Tea Mix)', [
        'LP',
        'Limited Edition',
      ]),
      arrival(9, 90, 'Tennessee'),
    ]);
    const notifications = bell();
    const found = jest.fn();
    window.addEventListener(VINYL_ARRIVALS_FOUND_EVENT, found);

    renderHook(() => useVinylArrivals(), { wrapper });

    await waitFor(() =>
      expect(notifications.current.notifications).toHaveLength(2)
    );
    expect(
      notifications.current.notifications.map(n => [n.type, n.title, n.message])
    ).toEqual([
      [
        'success',
        'Tennessee is out on vinyl',
        'LP · Album · YK Records · 2026',
      ],
      [
        'success',
        'Exhibit A (Original Sweet Tea Mix) is out on vinyl',
        'LP · Album · YK Records · 2026, and 1 more pressing',
      ],
    ]);
    expect(notifications.current.notifications[0].action).toEqual({
      label: 'See it',
      route: 'marketplace?tab=wishlist&list=new_releases',
    });
    // An open New Releases list is told, and they are seen once the bell
    // has them
    await waitFor(() => expect(found).toHaveBeenCalledTimes(1));
    window.removeEventListener(VINYL_ARRIVALS_FOUND_EVENT, found);
    await waitFor(() =>
      expect(mockSeen).toHaveBeenCalledWith([
        '136542-36962817',
        '136542-36962818',
        '9-90',
      ])
    );
  });

  it('shows an album once when the server did not hear it was seen', async () => {
    const pending = [arrival(9, 90, 'Tennessee')];
    mockClaim.mockResolvedValue(pending);
    mockSeen.mockRejectedValueOnce(new Error('offline'));
    const notifications = bell();
    renderHook(() => useVinylArrivals(), { wrapper });
    await waitFor(() => expect(mockSeen).toHaveBeenCalledTimes(1));

    await act(async () => {
      checkVinylArrivalsNow();
    });

    await waitFor(() => expect(mockSeen).toHaveBeenCalledTimes(2));
    expect(notifications.current.notifications).toHaveLength(1);
  });

  it('checks again every so often, and when asked', async () => {
    renderHook(() => useVinylArrivals(), { wrapper });
    await waitFor(() => expect(mockClaim).toHaveBeenCalledTimes(1));

    await act(async () => {
      jest.advanceTimersByTime(VINYL_ARRIVALS_POLL_MS);
    });
    expect(mockClaim).toHaveBeenCalledTimes(2);

    await act(async () => {
      checkVinylArrivalsNow();
    });
    expect(mockClaim).toHaveBeenCalledTimes(3);
  });

  it('does not ask twice at once', async () => {
    let finish: (value: WishlistNewRelease[]) => void = () => undefined;
    mockClaim.mockReturnValueOnce(
      new Promise(resolve => {
        finish = resolve;
      })
    );
    renderHook(() => useVinylArrivals(), { wrapper });

    await act(async () => {
      checkVinylArrivalsNow();
    });
    expect(mockClaim).toHaveBeenCalledTimes(1);

    await act(async () => finish([]));
  });

  it('says nothing when the server cannot be reached', async () => {
    mockClaim.mockRejectedValueOnce(new Error('offline'));
    const notifications = bell();

    renderHook(() => useVinylArrivals(), { wrapper });

    await waitFor(() => expect(mockClaim).toHaveBeenCalled());
    expect(notifications.current.notifications).toEqual([]);
  });
});
