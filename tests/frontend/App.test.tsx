import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import App from '../../src/renderer/App';

jest.mock('../../src/renderer/components/MainContent', () => ({
  __esModule: true,
  default: ({ currentPage }: { currentPage: string }) => <p>{currentPage}</p>,
}));
jest.mock('../../src/renderer/components/SyncStatusBar', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../src/renderer/components/Header', () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock('../../src/renderer/hooks/useJobPoller', () => ({
  useJobPoller: jest.fn(),
}));
jest.mock('../../src/renderer/hooks/useVinylArrivals', () => ({
  useVinylArrivals: jest.fn(),
}));
let mockIsPhone = true;
jest.mock('../../src/renderer/hooks/useMediaQuery', () => ({
  PHONE_MEDIA_QUERY: '(max-width: 768px)',
  useMediaQuery: () => mockIsPhone,
}));

describe('App navigation', () => {
  const content = () => document.querySelector('.content');
  const goTo = (hash: string) =>
    act(() => {
      window.location.hash = hash;
      window.dispatchEvent(new window.Event('hashchange'));
    });

  beforeEach(() => {
    mockIsPhone = true;
    // The shared setup's localStorage is a stub that returns undefined
    (localStorage.getItem as jest.Mock).mockImplementation((key: string) =>
      key === 'darkMode' ? 'false' : null
    );
    window.location.hash = '#settings';
  });

  const openMore = async () => {
    await userEvent.click(screen.getByRole('button', { name: 'More' }));
    expect(
      screen.getByRole('navigation', { name: 'More pages' })
    ).toBeInTheDocument();
  };

  it('has the sidebar on a computer and the bar on a phone', () => {
    const { rerender } = render(<App />);
    expect(document.querySelector('.phone-nav')).toBeInTheDocument();
    expect(document.querySelector('.sidebar')).not.toBeInTheDocument();

    mockIsPhone = false;
    rerender(<App key='computer' />);
    expect(document.querySelector('.phone-nav')).not.toBeInTheDocument();
    expect(document.querySelector('.sidebar')).toBeInTheDocument();
  });

  it('leaves focus alone when the app first loads', () => {
    render(<App />);
    expect(document.body).toHaveFocus();
  });

  it('moves focus to the page opened from the bar', async () => {
    render(<App />);
    await userEvent.click(screen.getByRole('button', { name: 'Home' }));
    expect(content()).toHaveFocus();
  });

  it('moves focus to the page opened from More', async () => {
    render(<App />);
    await openMore();
    expect(content()).toHaveAttribute('inert');
    await userEvent.click(screen.getByRole('button', { name: 'Playlists' }));
    expect(content()).toHaveFocus();
    expect(content()).not.toHaveAttribute('inert');
  });

  it('gives focus back to More when it is dismissed', async () => {
    render(<App />);
    await openMore();
    await userEvent.keyboard('{Escape}');
    expect(screen.getByRole('button', { name: 'More' })).toHaveFocus();
  });

  it('moves focus to the page when Back closes More', async () => {
    render(<App />);
    await openMore();
    goTo('#home');
    expect(
      screen.queryByRole('navigation', { name: 'More pages' })
    ).not.toBeInTheDocument();
    expect(content()).toHaveFocus();
  });
});
