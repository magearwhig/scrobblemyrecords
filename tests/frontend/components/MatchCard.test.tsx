import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';
import '@testing-library/jest-dom';

import MatchCard from '../../../src/renderer/components/MatchCard';
import { SellerMatch } from '../../../src/shared/types';

const match: SellerMatch = {
  id: 'm1',
  sellerId: 'vrp_pdx',
  releaseId: 1,
  masterId: 2,
  artist: 'Luna',
  title: 'Lunapark',
  format: ['LP'],
  condition: 'VG+',
  price: 30,
  currency: 'USD',
  listingUrl: 'https://www.discogs.com/sell/item/1',
  listingId: 1,
  dateFound: 0,
  notified: true,
  status: 'seen',
};

describe('MatchCard', () => {
  it('can be dismissed, whatever its status', async () => {
    const onDismiss = jest.fn();
    render(
      <MatchCard
        match={match}
        formatPrice={p => `$${p}`}
        formatRelativeTime={() => 'today'}
        getSellerDisplayName={s => s}
        onMarkAsSeen={jest.fn()}
        onVerify={jest.fn()}
        onDismiss={onDismiss}
        markingAsSeen={false}
        verifying={false}
      />
    );

    await userEvent.click(
      screen.getByRole('button', { name: 'Dismiss Luna - Lunapark' })
    );

    expect(onDismiss).toHaveBeenCalledWith('m1');
  });
});
