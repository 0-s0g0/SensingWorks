import { expect, test } from '@playwright/test';
import { createSeed } from '../../src/lib/seed';
import { initialSubmissions } from '../../src/lib/submissions';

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
  await expect(page.getByRole('tab', { name: '報酬条件' })).toHaveCount(0);
  await expect(page.getByRole('tab', { name: /申請・レビュー/ })).toBeVisible();
  await page.getByRole('link', { name: '提出物', exact: true }).click();
  await expect(page.getByText('バージョン 3.1')).toBeVisible();
  await page.getByRole('button', { name: '2026-12-14 砂田 1件' }).click();
  await page.getByLabel('1122-29実証yolo解析報告レジュメのポイント').fill('80');
  await page.getByRole('button', { name: '保存', exact: true }).click();
  await expect(page.getByText('保存しました', { exact: true })).toBeVisible();
  await expect(
    page.getByRole('table', { name: '週ごとの提出数' }).getByText('1件 · 80 pt'),
  ).toBeVisible();
  await page.getByRole('button', { name: '報告書を追加' }).click();
  await page.getByLabel('タイトル', { exact: true }).first().fill('追加の報告');
  await page.getByRole('dialog').getByRole('button', { name: '追加', exact: true }).click();
  await expect(
    page.getByRole('table', { name: '週ごとの提出数' }).getByText('2件 · 80 pt（一部未採点）'),
  ).toBeVisible();
  const extra = page.locator('.submission-detail').filter({ hasText: '追加の報告' });
  await extra.getByRole('button', { name: '集計から除外' }).click();
  await expect(
    page.getByRole('table', { name: '週ごとの提出数' }).getByText('1件 · 80 pt'),
  ).toBeVisible();
  await page.getByText('集計から除外した報告書（1件）').click();
  await page.getByRole('button', { name: '集計に戻す' }).click();
  await expect(
    page.getByRole('table', { name: '週ごとの提出数' }).getByText('2件 · 80 pt（一部未採点）'),
  ).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: '2026-12-14 砂田 2件' }).click();
  await expect(page.getByLabel('1122-29実証yolo解析報告レジュメのポイント')).toHaveValue('80');
});

for (const role of ['TEAM', 'LEADER'] as const) {
  test(`${role} sees only their own submissions and no profile link`, async ({ page }) => {
    const state = createSeed();
    const person = state.users.find((u) => u.id === 'demo-aoki')!;
    person.role = role;
    person.userNumber = 3;
    const report = initialSubmissions.find((s) => s.date === '2026-12-08' && s.authorNumber === 3)!;
    state.submissionScores.push({
      id: report.id,
      userId: person.id,
      points: 80,
      updatedBy: 'admin-test',
      updatedAt: new Date().toISOString(),
    });
    await page.addInitScript(
      ({ state, userId }) => {
        localStorage.setItem('sensingworks-firebase-demo-v2', JSON.stringify({ state, userId }));
      },
      { state, userId: person.id },
    );
    await page.goto('/');
    await expect(page).toHaveURL(/\/submissions\/?$/);
    await expect(page.getByRole('link', { name: 'ホーム', exact: true })).toHaveCount(0);
    const table = page.getByRole('table', { name: '週ごとの提出数' });
    await expect(table.getByRole('columnheader', { name: '砂田' })).toBeVisible();
    await expect(table.getByRole('columnheader', { name: '濵小路' })).toHaveCount(0);
    await expect(table.getByRole('columnheader', { name: '養父' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'マイ実績' })).toHaveCount(0);
    await page.getByRole('button', { name: '2026-12-14 砂田 1件' }).click();
    await expect(page.getByText('1122-29実証yolo解析報告レジュメ')).toBeVisible();
    await expect(page.getByRole('dialog')).not.toContainText('80 pt');
    await expect(table).not.toContainText('80 pt');
  });
}
