import { test, expect } from '@playwright/test';
import { createSeed } from '../../src/lib/seed';
test('Team saves a route, reuses it across days, and ADMIN approves before management applies costs', async ({
  page,
}) => {
  const state = createSeed();
  state.users.push({ id: 'admin', name: '管理者', role: 'ADMIN', active: true });
  await page.addInitScript((state) => {
    if (!localStorage.getItem('sensingworks-firebase-demo-v2'))
      localStorage.setItem(
        'sensingworks-firebase-demo-v2',
        JSON.stringify({ state, userId: 'demo-aoki' }),
      );
  }, state);
  await page.goto('/travel');
  await page.getByLabel('表示月').fill('2026-09');
  await page.getByRole('button', { name: '2026-09-24 未登録' }).click();
  await page.getByRole('button', { name: '新しく追加する' }).click();
  await page.getByLabel('出発地', { exact: true }).fill('自宅');
  await page.getByLabel('到着地', { exact: true }).fill('研究室');
  await page.getByLabel('バス代（片道・円）').fill('220');
  await page.getByLabel('電車代（片道・円）').fill('350');
  await page.getByLabel('駐車場代（1日分・円）').fill('500');
  await expect(page.getByLabel('交通費合計')).toContainText('1,640');
  await page.getByLabel('よく使う経路の名前').fill('いつもの経路');
  await page.getByRole('button', { name: 'この経路を保存' }).click();
  await page.getByRole('button', { name: '交通費を申請', exact: true }).click();
  await expect(page.getByText('保存状態：承認待ち')).toBeVisible();
  await expect(page.getByRole('button', { name: '2026-09-24 承認待ち' })).toBeVisible();
  await page.getByRole('button', { name: '2026-09-25 未登録' }).click();
  await page.getByLabel('保存した経路を選択').selectOption({ label: 'いつもの経路' });
  await expect(page.getByRole('group').getByText('自宅 → 研究室')).toBeVisible();
  await page.getByRole('button', { name: '経路を編集' }).click();
  await expect(page.getByLabel('出発地', { exact: true })).toHaveValue('自宅');
  await page.getByLabel('片道・往復').selectOption('ONE_WAY');
  await expect(page.getByLabel('交通費合計')).toContainText('1,070');
  await page.getByRole('button', { name: '下書き保存', exact: true }).click();
  await expect(page.getByText('保存状態：下書き')).toBeVisible();
  await expect(page.getByRole('button', { name: '2026-09-25 下書き' })).toBeVisible();
  await page.reload();
  await page.getByLabel('表示月').fill('2026-09');
  await page.getByRole('button', { name: '2026-09-25 下書き' }).click();
  await page.getByRole('button', { name: '経路を編集' }).click();
  await expect(page.getByLabel('出発地', { exact: true })).toHaveValue('自宅');
  await page.evaluate((ownerId) => {
    const v = JSON.parse(localStorage.getItem('sensingworks-firebase-demo-v2')!);
    v.userId = ownerId;
    localStorage.setItem('sensingworks-firebase-demo-v2', JSON.stringify(v));
  }, 'admin');
  await page.goto('/admin');
  await page.getByLabel('管理の対象月').fill('2026-09');
  const pending = page.getByRole('button', { name: '青木 海斗 2026-09-24 承認待ち', exact: true });
  await pending.click();
  await expect(page.getByRole('dialog')).toContainText('¥1,640');
  await page.getByRole('button', { name: '承認', exact: true }).click();
  await expect(
    page.getByRole('button', { name: '青木 海斗 2026-09-24 承認済', exact: true }),
  ).toBeVisible();

  await page
    .getByRole('table', { name: '月末精算一覧' })
    .getByRole('button', { name: new RegExp(state.users.find((u) => u.id === 'demo-aoki')!.name) })
    .click();
  await page.getByLabel('対象期間の開始日').fill('2026-09-01');
  await page.getByLabel('対象期間の終了日').fill('2026-09-30');
  await page.getByRole('button', { name: '承認済み交通費を明細に反映' }).click();
  await expect(page.getByLabel('交通費（円）', { exact: true })).toHaveValue('1640');
});

test('selects a saved route and submits without opening the edit form', async ({ page }) => {
  const state = createSeed();
  const route = { departure: '自宅', arrival: '事務所', trip: 'ROUND_TRIP' as const, busFare: 100, trainFare: 200, parkingFee: 0 };
  state.travelTemplates.push({ ...route, id: 'demo-aoki_通勤', userId: 'demo-aoki', name: '通勤' });
  state.travelClaims.push({ ...route, id: 'demo-aoki_2026-09-20', userId: 'demo-aoki', date: '2026-09-20', status: 'APPROVED' });
  state.travelClaims.push({ ...route, id: 'demo-aoki_2026-09-21', userId: 'demo-aoki', date: '2026-09-21', status: 'REJECTED' });
  await page.addInitScript((state) => localStorage.setItem('sensingworks-firebase-demo-v2', JSON.stringify({ state, userId: 'demo-aoki' })), state);
  await page.goto('/travel');
  await page.getByLabel('表示月').fill('2026-09');
  await expect(page.getByRole('button', { name: '2026-09-20 承認済' })).toBeVisible();
  await expect(page.getByRole('button', { name: '2026-09-21 不承認' })).toBeVisible();
  await page.getByRole('button', { name: '2026-09-20 承認済' }).click();
  await expect(page.getByRole('button', { name: '新しく追加する' })).toBeDisabled();
  await page.getByRole('button', { name: '2026-09-22 未登録' }).click();
  await page.getByLabel('保存した経路を選択').selectOption({ label: '通勤' });
  await expect(page.getByLabel('出発地', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: '交通費を申請' }).click();
  await expect(page.getByRole('button', { name: '2026-09-22 承認待ち' })).toBeVisible();
});
