import { test, expect } from '@playwright/test';

test.describe('Smoke Tests', () => {
  test('app loads and shows header', async ({ page }) => {
    await page.goto('/');

    // Header is always visible
    await expect(
      page.getByRole('heading', { name: /Listenography/i })
    ).toBeVisible();
  });

  test('sidebar navigation is visible', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Phones have the bottom bar instead');

    await page.goto('/');

    const label = (text: string) =>
      page.locator('.sidebar .nav-link-label', { hasText: text });

    // The main pages are always there; the rest are behind More
    for (const main of ['Home', 'Stats', 'Collection', 'Marketplace']) {
      await expect(label(main)).toBeVisible();
    }
    await expect(label('Discard Pile')).toHaveCount(0);

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(label('Discard Pile')).toBeVisible();
  });

  test('phone navigation is a bar at the bottom, with the rest behind More', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');

    await expect(page.locator('.sidebar')).toHaveCount(0);
    const bar = page.locator('.phone-nav');
    await expect(bar).toBeInViewport({ ratio: 1 });

    await bar.getByRole('button', { name: 'More' }).click();
    await page
      .locator('.phone-more')
      .getByRole('button', { name: 'Settings' })
      .click();
    await expect(page).toHaveURL(/#settings/);
    await expect(page.locator('.phone-more')).toHaveCount(0);

    await bar.getByRole('button', { name: 'Home' }).click();
    await expect(page).toHaveURL(/#home/);
  });

  test('unauthenticated home page shows welcome message', async ({ page }) => {
    // This test only works on CI where there are no real credentials.
    // Locally the backend is authenticated so mocking browser requests has no effect.
    test.skip(!process.env.CI, 'Only runs on CI (no real auth credentials)');

    await page.goto('/');

    await expect(page.getByText('Welcome to RecordScrobbles')).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Connect Accounts/i })
    ).toBeVisible();
  });

  test('settings page loads with connections tab', async ({ page }) => {
    await page.goto('/#settings');

    await expect(
      page.getByRole('heading', { name: /Settings/i }).first()
    ).toBeVisible();
    await expect(page.getByText('Account Connections')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Discogs', exact: true })
    ).toBeVisible();
  });

  test('settings page has connection buttons', async ({ page }) => {
    await page.goto('/#settings');

    await expect(
      page.getByRole('button', { name: /Connect to Discogs/i })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Connect to Last\.fm/i })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: /Clear All Authentication/i })
    ).toBeVisible();
  });

  test('navigating between pages works', async ({ page, isMobile }) => {
    test.skip(isMobile, 'Phones have the bottom bar instead');

    await page.goto('/');

    // Click Settings in sidebar (nav items use .nav-link, not <a role="link">)
    await page.locator('.nav-link-label', { hasText: 'Settings' }).click();
    await expect(page).toHaveURL(/#settings/);
    await expect(
      page.getByRole('heading', { name: /Settings/i }).first()
    ).toBeVisible();

    // Click Home in sidebar
    await page.locator('.nav-link-label', { hasText: 'Home' }).click();
    await expect(page).toHaveURL(/#home/);
  });

  test('backend health endpoint responds', async ({ page }) => {
    // On CI, BACKEND_PORT is set explicitly. Locally the port varies
    // per user's .env, so skip (other tests already verify the backend).
    test.skip(!process.env.CI, 'Backend port varies locally');

    const response = await page.request.get(
      `http://127.0.0.1:${process.env.BACKEND_PORT}/health`
    );
    expect(response.ok()).toBeTruthy();
    const body = await response.json();
    expect(body.status).toBe('ok');
  });
});
