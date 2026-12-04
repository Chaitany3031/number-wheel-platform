import { test, expect } from '@playwright/test';

test.describe('Multiplayer Single-Server Number Wheel E2E', () => {
  test('synchronizes timer & round across desktop and mobile browsers, enforces RBAC, and recovers on refresh', async ({
    browser,
  }) => {
    const desktopCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const mobileCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const adminCtx = await browser.newContext({ viewport: { width: 1280, height: 800 } });

    const page1 = await desktopCtx.newPage();
    const page2 = await mobileCtx.newPage();
    const adminPage = await adminCtx.newPage();

    try {
      await Promise.all([page1.goto('/'), page2.goto('/')]);

      // Verify mobile has zero horizontal overflow
      const mobileOverflow = await page2.evaluate(() => {
        return document.documentElement.scrollWidth > document.documentElement.clientWidth;
      });
      expect(mobileOverflow).toBe(false);

      // Both clients show the exact same round number
      await expect(page1.getByTestId('round-number')).toContainText('Round #');
      await expect(page2.getByTestId('round-number')).toContainText('Round #');
      const roundText1 = await page1.getByTestId('round-number').innerText();
      const roundText2 = await page2.getByTestId('round-number').innerText();
      expect(roundText1).toBe(roundText2);

      // Both clients show synchronized countdown timer within <= 2s
      const parseSec = (t: string) => {
        const m = t.match(/(\d+)s/);
        return m ? Number(m[1]) : -1;
      };
      const t1 = parseSec(await page1.getByTestId('countdown-timer').innerText());
      const t2 = parseSec(await page2.getByTestId('countdown-timer').innerText());
      if (t1 >= 0 && t2 >= 0) {
        expect(Math.abs(t1 - t2)).toBeLessThanOrEqual(2);
      }

      // Sign in as Demo Player 1 on page1
      await page1.goto('/login');
      await page1.getByRole('button', { name: /Demo Player 1/i }).click();
      await page1.getByRole('button', { name: /Sign In to Arena/i }).click();
      await expect(page1).toHaveURL('/');

      // Ensure Admin starts/resumes game to BETTING_OPEN if needed, and test admin pause sync
      await adminPage.goto('/login');
      await adminPage.getByRole('button', { name: /Super Admin/i }).click();
      await adminPage.getByRole('button', { name: /Sign In to Arena/i }).click();
      await expect(adminPage).toHaveURL('/admin');

      await adminPage.getByRole('link', { name: 'Game Control' }).click();
      await adminPage.getByTestId('admin-btn-next').click();
      await expect(page1.getByTestId('round-phase-badge')).toContainText('PREDICTIONS OPEN', {
        timeout: 10_000,
      });
      await expect(page2.getByTestId('round-phase-badge')).toContainText('PREDICTIONS OPEN', {
        timeout: 10_000,
      });

      // Player 1 places a prediction of 10 pts on number 5
      const balanceBefore = Number(
        (await page1.getByTestId('player-balance').innerText()).replace(/,/g, '')
      );
      await page1.getByTestId('chip-10').click();
      await page1.getByTestId('number-btn-5').click();
      await expect(page1.getByTestId('total-bet')).toHaveText('10');
      const balanceAfter = Number(
        (await page1.getByTestId('player-balance').innerText()).replace(/,/g, '')
      );
      expect(balanceAfter).toBe(balanceBefore - 10);

      // Refresh page1 and confirm round & bet persist from backend
      await page1.reload();
      await expect(page1.getByTestId('total-bet')).toHaveText('10');

      // Security: Player 1 cannot access /admin UI or mutate global state via API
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

      // Admin pauses game -> both page1 (navigate back to /) and page2 immediately show PAUSED BY ADMIN
      await page1.goto('/');
      await adminPage.getByTestId('admin-btn-pause').click();
      await expect(page1.getByTestId('round-phase-badge')).toContainText('PAUSED BY ADMIN', {
        timeout: 10_000,
      });
      await expect(page2.getByTestId('round-phase-badge')).toContainText('PAUSED BY ADMIN', {
        timeout: 10_000,
      });

      // Resume so server remains healthy for interactive demo
      await adminPage.getByTestId('admin-btn-resume').click();
      await expect(page1.getByTestId('round-phase-badge')).toContainText('PREDICTIONS OPEN', {
        timeout: 10_000,
      });
    } finally {
      await desktopCtx.close();
      await mobileCtx.close();
      await adminCtx.close();
    }
  });
});
