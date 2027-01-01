import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import { QuickActionsGrid } from '../../../../src/renderer/components/dashboard/QuickActionsGrid';

describe('QuickActionsGrid', () => {
  afterEach(() => {
    window.location.hash = '';
  });

  it.each([
    [/active seller matches/, '#marketplace?tab=matches'],
    [/played but don't own/, '#discovery'],
    [/want list/, '#marketplace?tab=wishlist'],
    [/need some attention/, '#what-to-play?tab=dusty'],
  ])('opens the list that %s counts', (name, hash) => {
    render(
      <QuickActionsGrid
        actions={{
          newSellerMatches: 2,
          missingAlbumsCount: 5,
          wantListCount: 10,
          dustyCornersCount: 8,
        }}
      />
    );

    fireEvent.click(screen.getByRole('button', { name }));

    expect(window.location.hash).toBe(hash);
  });
});
