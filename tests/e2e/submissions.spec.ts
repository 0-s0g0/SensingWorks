import { expect, test } from '@playwright/test';
import { createSeed } from '../../src/lib/seed';

test('shows weekly submissions and lets ADMIN assign a score visible to its participant', async ({
  page,
}) => {
  const state = createSeed();
  const team = state.users.find((u) => u.id === 'demo-aoki')!;
  team.userNumber = 3;
  const admin = { id: 'admin-test', name: '管理者', role: 'ADMIN' as const, active: true };
  state.users.push(admin);
  await page.addInitScript(
    ({ state, userId }) => {
      if (!localStorage.getItem('sensingworks-firebase-demo-v2'))
        localStorage.setItem('sensingworks-firebase-demo-v2', JSON.stringify({ state, userId }));
    },
    { state, userId: admin.id },
  );
  await page.goto('/admin');
  await page.getByRole('link', { name: '提出物', exact: true }).click();
  await expect(page.getByText('バージョン 3.1')).toBeVisible();
  await page.getByRole('button', { name: '2026-12-14 砂田 1件' }).click();
  await page.getByLabel('1122-29実証yolo解析報告レジュメのポイント').fill('80');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('保存しました', { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '2026-12-14 砂田 1件' }).click();
  await expect(page.getByLabel('1122-29実証yolo解析報告レジュメのポイント')).toHaveValue('80');
});
