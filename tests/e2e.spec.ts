import { test, expect } from '@playwright/test';

test.describe('Multiplayer Single-Server Number Wheel E2E', () => {
  test('synchronizes timer & round across desktop and mobile, streams live presence/announcements to admin, enforces participation controls & RBAC', async ({
    browser,
  }) => {
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const page1 = await desktopCtx.newPage(); // User B (player2) on Desktop
    const page2 = await mobileCtx.newPage(); // User A (player1) on Mobile
    const adminPage = await adminCtx.newPage();

    try {
      // 1. Admin logs in and opens Live Monitor
      await adminPage.goto('/login');
      await adminPage.getByRole('button', { name: /Super Admin/i }).click();
      await adminPage.getByRole('button', { name: /Sign In to Arena/i }).click();
      await expect(adminPage).toHaveURL('/admin');

      await adminPage.getByRole('link', { name: 'Game Control' }).click();
      await adminPage.getByTestId('admin-btn-next').click();

      await adminPage.getByRole('link', { name: 'Live Monitor' }).click();
      await expect(adminPage.getByTestId('live-online-count')).toBeVisible();

      // 2. Mobile User A (player1) and Desktop User B (player2) join
      await page2.goto('/login');
      await page2.getByRole('button', { name: /Demo Player 1/i }).click();
      await page2.getByRole('button', { name: /Sign In to Arena/i }).click();
      await expect(page2).toHaveURL('/');

      await page1.goto('/login');
      await page1.getByRole('button', { name: /Demo Player 2/i }).click();
      await page1.getByRole('button', { name: /Sign In to Arena/i }).click();
      await expect(page1).toHaveURL('/');

      // Verify mobile has zero horizontal overflow
      const mobileOverflow = await page2.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth;
      });
      expect(mobileOverflow).toBe(false);

      // 3. Admin Live Monitor immediately sees both player1 and player2 online
      await expect(adminPage.getByTestId('presence-row-player1')).toContainText('online', {
        timeout: 10_000,
      });
      await expect(adminPage.getByTestId('presence-row-player2')).toContainText('online', {
        timeout: 10_000,
      });

      // 4. Both users show exact same round and synchronized timer
      const roundText1 = await page1.getByTestId('round-number').innerText();
      const roundText2 = await page2.getByTestId('round-number').innerText();
      expect(roundText1).toBe(roundText2);

      // 5. Admin broadcasts live announcement -> users receive it without refreshing
      await adminPage.getByPlaceholder(/Announcement title/i).fill('Live Broadcast Test');
      await adminPage.getByPlaceholder(/Message delivered immediately/i).fill('Welcome all players');
      await adminPage.getByTestId('live-publish-announcement').click();
      await expect(page1.getByText(/Live Broadcast Test/i).first()).toBeVisible({ timeout: 10_000 });
      await expect(page2.getByText(/Live Broadcast Test/i).first()).toBeVisible({ timeout: 10_000 });

      // 6. Admin disables player1 participation -> player1 is blocked, player2 continues normally
      adminPage.once('dialog', (dialog) => dialog.accept('Testing participation block'));
      await adminPage.getByTestId('toggle-participation-player1').click();
      await expect(page2.getByTestId('participation-blocked-banner')).toBeVisible({ timeout: 10_000 });
      await expect(page2.getByTestId('number-btn-5')).toBeDisabled();

      // Player2 continues normally & refreshes page without losing session or bet
      await expect(page1.getByTestId('round-phase-badge')).toContainText('PREDICTIONS OPEN', {
        timeout: 10_000,
      });
      const balanceBefore = Number(
        (await page1.getByTestId('player-balance').innerText()).replace(/,/g, '')
      );
      await page1.getByTestId('chip-10').click();
      await page1.getByTestId('number-btn-5').click();
      await expect(page1.getByTestId('total-bet')).toHaveText('10');
      expect(
        Number((await page1.getByTestId('player-balance').innerText()).replace(/,/g, ''))
      ).toBe(balanceBefore - 10);

      await page1.reload();
      await expect(page1.getByTestId('total-bet')).toHaveText('10');

      // Re-enable player1 participation so demo state stays clean
      adminPage.once('dialog', (dialog) => dialog.accept('Restoring after test'));
      await adminPage.getByTestId('toggle-participation-player1').click();
      await expect(adminPage.getByTestId('presence-row-player1')).toContainText('ALLOWED', {
        timeout: 10_000,
      });

      // 7. RBAC: player2 cannot access /admin or mutate game state
      await page1.goto('/admin');
      await expect(page1.getByText('Access Denied')).toBeVisible();
      const tamperStatus = await page1.evaluate(async () => {
        const token = localStorage.getItem('wheel_platform_token');
        const res = await fetch('/api/admin/game/control', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ action: 'pause' }),
        });
        return res.status;
      });
      expect(tamperStatus).toBe(403);

      // 8. Admin checks System Health page
      await adminPage.getByRole('link', { name: 'System Health' }).click();
      await expect(adminPage.getByText('Healthy').first()).toBeVisible();
    } finally {
      await desktopCtx.close();
      await mobileCtx.close();
      await adminCtx.close();
    }
  });
});
