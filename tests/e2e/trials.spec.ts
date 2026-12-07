import { expect, test } from '@playwright/test';
import { createSeed } from '../../src/lib/seed';

test('open a trial date and save multiple participation roles', async ({ page }) => {
  const state = createSeed();
  const admin = { id: 'trial-admin', name: '管理者', role: 'ADMIN' as const, active: true };
  state.users.push(admin);
  await page.addInitScript(
    ({ state, userId }) => {
      if (!localStorage.getItem('sensingworks-firebase-demo-v2'))
        localStorage.setItem('sensingworks-firebase-demo-v2', JSON.stringify({ state, userId }));
    },
    { state, userId: admin.id },
  );
  await page.goto('/admin');
  await page.getByRole('link', { name: '実証', exact: true }).click();
  const date = '2026-11-15';
  await page.getByLabel('新しい実証日').fill(date);
  await page.getByRole('button', { name: 'この日を開く' }).click();
  await page.getByLabel('運転（15pt / 時間）').fill('1');
  await page.getByLabel('同乗（12pt / 時間）').fill('2');
  await page.getByRole('button', { name: '参加者を追加' }).click();
  await expect(page.getByText('実証記録を保存しました。')).toBeVisible();
  await expect(page.getByText('運転 15pt × 1h、同乗 12pt × 2h ＝ 39 pt')).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: `${date} 1件 開く` }).click();
  await expect(page.getByText('運転 15pt × 1h、同乗 12pt × 2h ＝ 39 pt')).toBeVisible();
});
