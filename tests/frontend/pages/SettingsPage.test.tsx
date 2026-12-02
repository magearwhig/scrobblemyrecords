import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@testing-library/jest-dom';
import React from 'react';

import { AppProvider } from '../../../src/renderer/context/AppContext';
import { AuthProvider } from '../../../src/renderer/context/AuthContext';
import SettingsPage from '../../../src/renderer/pages/SettingsPage';
import ApiService from '../../../src/renderer/services/api';
import { DataQualityIssue } from '../../../src/shared/types';

const mockAuthValue = {
  authStatus: {
    discogs: { authenticated: false },
    lastfm: { authenticated: false },
  },
  setAuthStatus: jest.fn(),
};

const renderWithProviders = (ui: React.ReactElement) => {
  return render(
    <AppProvider>
      <AuthProvider value={mockAuthValue}>{ui}</AuthProvider>
    </AppProvider>
  );
};

describe('SettingsPage', () => {
  let user: ReturnType<typeof userEvent.setup>;

  beforeEach(() => {
    user = userEvent.setup();
  });
  it('renders the settings page title', () => {
    renderWithProviders(<SettingsPage />);

    expect(
      screen.getByRole('heading', { level: 1, name: 'Settings' })
    ).toBeInTheDocument();
  });

  it('renders the description text', () => {
    renderWithProviders(<SettingsPage />);

    expect(
      screen.getByText(
        'Configure your connections, integrations, mappings, and preferences'
      )
    ).toBeInTheDocument();
  });

  it('renders all seven tabs', () => {
    renderWithProviders(<SettingsPage />);

    expect(screen.getByText('Connections')).toBeInTheDocument();
    expect(screen.getByText('Integrations')).toBeInTheDocument();
    expect(screen.getByText('Mappings')).toBeInTheDocument();
    expect(screen.getByText('Data Quality')).toBeInTheDocument();
    expect(screen.getByText('Filters')).toBeInTheDocument();
    expect(screen.getByText('Wishlist')).toBeInTheDocument();
    expect(screen.getByText('Backup')).toBeInTheDocument();
  });

  describe('Data Quality tab', () => {
    const issue = (id: string) =>
      ({
        id,
        revision: `r-${id}`,
        kind: 'artist-spelling',
        group: 'artists',
        confidence: 'likely',
        candidates: [
          { id: 'a', name: `A ${id}`, plays: 2, spellings: [], canKeep: true },
          { id: 'b', name: `B ${id}`, plays: 1, spellings: [], canKeep: true },
        ],
        targetId: 'a',
        evidence: [],
        plays: 3,
      }) as DataQualityIssue;

    afterEach(() => jest.restoreAllMocks());

    it('badges the tab with the open issues and opens the list', async () => {
      jest.spyOn(ApiService.prototype, 'getDataQuality').mockResolvedValue({
        open: [issue('1'), issue('2')],
        ignored: [],
        applied: [],
      });
      renderWithProviders(<SettingsPage />);

      const tab = screen.getByRole('tab', { name: /Data Quality/ });
      expect(await within(tab).findByText('2')).toBeInTheDocument();

      await user.click(tab);

      expect(tab).toHaveClass('active');
      expect(
        await screen.findByRole('heading', { name: 'Artists (2)' })
      ).toBeInTheDocument();
    });

    it('opens from the address, e.g. a link to ?tab=data-quality', async () => {
      jest
        .spyOn(ApiService.prototype, 'getDataQuality')
        .mockResolvedValue({ open: [], ignored: [], applied: [] });
      window.location.hash = '#settings?tab=data-quality';
      renderWithProviders(<SettingsPage />);

      expect(screen.getByRole('tab', { name: /Data Quality/ })).toHaveClass(
        'active'
      );
      window.location.hash = '';
    });
  });

  it('renders within a header card container', () => {
    renderWithProviders(<SettingsPage />);

    const headingElement = screen.getByRole('heading', {
      level: 1,
      name: 'Settings',
    });
    const cardElement = headingElement.closest('.settings-header-card');
    expect(cardElement).toBeInTheDocument();
  });

  it('has proper structure with main container', () => {
    const { container } = renderWithProviders(<SettingsPage />);

    const mainDiv = container.firstChild;
    expect(mainDiv?.nodeName).toBe('DIV');
    expect(mainDiv).toHaveClass('settings-page');

    const headerCard = mainDiv?.firstChild;
    expect(headerCard).toHaveClass('settings-header-card');
  });

  it('starts on Connections tab by default', () => {
    renderWithProviders(<SettingsPage />);

    // Connections tab should be active
    const connectionsTab = screen.getByRole('tab', {
      name: /Connections/i,
    });
    expect(connectionsTab).toHaveClass('active');

    // Should show connection-related content
    expect(screen.getByText('Account Connections')).toBeInTheDocument();
  });

  it('can switch to Integrations tab', async () => {
    renderWithProviders(<SettingsPage />);

    const integrationsTab = screen.getByRole('tab', {
      name: /Integrations/i,
    });
    await user.click(integrationsTab);

    expect(integrationsTab).toHaveClass('active');
    expect(screen.getByText('Last.fm Sync')).toBeInTheDocument();
  });

  it('can switch to Mappings tab', async () => {
    renderWithProviders(<SettingsPage />);

    const mappingsTab = screen.getByRole('tab', { name: /Mappings/i });
    await user.click(mappingsTab);

    expect(mappingsTab).toHaveClass('active');
    expect(screen.getByText('Artist Name Mappings')).toBeInTheDocument();
  });

  it('can switch to Filters tab', async () => {
    renderWithProviders(<SettingsPage />);

    const filtersTab = screen.getByRole('tab', { name: /Filters/i });
    await user.click(filtersTab);

    expect(filtersTab).toHaveClass('active');
    expect(screen.getByText('Hidden Discovery Items')).toBeInTheDocument();
  });

  it('can switch to Wishlist tab', async () => {
    renderWithProviders(<SettingsPage />);

    const wishlistTab = screen.getByRole('tab', { name: /Wishlist/i });
    await user.click(wishlistTab);

    expect(wishlistTab).toHaveClass('active');
    expect(screen.getByText('Wishlist Settings')).toBeInTheDocument();
  });
});
