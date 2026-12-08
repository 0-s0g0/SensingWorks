import { test, expect } from '@playwright/test';
const owner = '高橋 直樹 / Owner',
  team = '青木 海斗 / Team';
const switchTo = async (page: import('@playwright/test').Page, label: string) =>
  page.getByLabel('デモユーザー切替').selectOption({ label });

test('ポイント非表示でも本人は作業条件を確認でき管理者にはポイントが見える', async ({ page }) => {
  await page.goto('/rewards');
  await switchTo(page, owner);
  await page.getByLabel('工程（中工程）').selectOption('mission-2-3');
  await page.getByRole('combobox', { name: /担当者/ }).selectOption({ label: '青木 海斗' });
  await page.getByLabel('業務内容').fill('対象作業');
  await page.getByLabel('提出物・成果物').fill('成果物');
  await page.getByLabel(/^達成条件/).fill('完了条件');
  await page.getByLabel(/^ポイント数/).fill('150');
  await page.getByLabel('提出期限').fill('2026-12-20');
  await page.getByRole('button', { name: '下書きとして作成' }).click();
  await page.getByRole('button', { name: '担当者に提示する' }).click();
  await expect(page.locator('main')).toContainText('150pt');
  await switchTo(page, team);
  await expect(page.locator('main')).toContainText('対象作業');
  await expect(page.locator('main')).not.toContainText('150pt');
  await expect(page.getByRole('button', { name: '内容を確認しました' })).toBeVisible();
});

test('報酬条件の作成→提示→本人確認→着手→成果提出→承認でポイントが確定する（デモモード）', async ({
  page,
}) => {
  await page.goto('/rewards');
  await switchTo(page, owner);
  await page.getByLabel('工程（中工程）').selectOption('mission-2-3');
  await page.getByRole('combobox', { name: /担当者/ }).selectOption({ label: '青木 海斗' });
  await page.getByLabel('業務内容').fill('ESP32複数台でCSIを同時取得し、手順書にまとめる');
  await page.getByLabel('提出物・成果物').fill('手順書（PDF）');
  await page.getByLabel(/^達成条件/).fill('3台同時でCSIを取得し、再現手順が通じること');
  await page.getByLabel(/^ポイント数/).fill('150');
  await page.getByLabel('提出期限').fill('2026-12-20');
  await page.getByRole('button', { name: '下書きとして作成' }).click();
  await page.getByRole('button', { name: '担当者に提示する' }).click();

  // 担当者は、確認するまで着手できない。
  await switchTo(page, team);
  await page.goto('/wbs/#mission-2-3');
  await expect(page.getByRole('dialog')).toContainText('報酬条件を確認');
  await page.goto('/rewards');
  await expect(page.locator('main')).toContainText('本人の確認待ち');
  await expect(page.locator('main')).toContainText('電子署名ではありません');
  await page.getByRole('button', { name: '内容を確認しました' }).click();
  await page.getByLabel('作業内容').fill('3台同時でCSIを取得しました');
  await page.getByLabel(/^成果物・保存先のリンク/).fill('https://example.com/report');
  await page.getByRole('button', { name: '提出する' }).click();
  await expect(page.locator('main')).toContainText('確認待ち');

  // 管理者は、事前の150ptをそのまま確定する（点数は変更できない）。
  await switchTo(page, owner);
  await page.goto('/rewards');
  await expect(page.locator('main')).toContainText('事前に提示した150ptがそのまま確定します');
  await page.getByRole('button', { name: '承認してポイントを確定' }).click();
  await expect(page.locator('main')).toContainText('確定済み');

  await switchTo(page, team);
  await page.goto('/profile');
  await expect(page.getByRole('row').filter({ hasText: '青木 海斗' })).toContainText('380pt');
});

test('担当者本人以外のTEAMメンバーには、承認ボタンが表示されない', async ({ page }) => {
  await page.goto('/rewards');
  await switchTo(page, owner);
  await page.getByLabel('工程（中工程）').selectOption('mission-2-3');
  await page.getByRole('combobox', { name: /担当者/ }).selectOption({ label: '青木 海斗' });
  await page.getByLabel('業務内容').fill('作業');
  await page.getByLabel('提出物・成果物').fill('成果物');
  await page.getByLabel(/^達成条件/).fill('条件');
  await page.getByLabel(/^ポイント数/).fill('10');
  await page.getByLabel('提出期限').fill('2026-12-20');
  await page.getByRole('button', { name: '下書きとして作成' }).click();
  await page.getByRole('button', { name: '担当者に提示する' }).click();
  await switchTo(page, team);
  await page.getByRole('button', { name: '内容を確認しました' }).click();
  await page.getByLabel('作業内容').fill('実施しました');
  await page.getByRole('button', { name: '提出する' }).click();
  await switchTo(page, '田中 美咲 / Team');
  await expect(page.getByRole('link', { name: '報酬' })).toBeVisible();
  await expect(page.getByRole('button', { name: '承認してポイントを確定' })).toHaveCount(0);
});

test('差し戻し→条件の変更と再確認→再提出→承認→訂正（デモモード）', async ({ page }) => {
  page.on('dialog', (d) => d.accept());
  await page.goto('/rewards');
  await switchTo(page, owner);
  await page.getByLabel('工程（中工程）').selectOption('mission-2-3');
  await page.getByRole('combobox', { name: /担当者/ }).selectOption({ label: '青木 海斗' });
  await page.getByLabel('業務内容').fill('作業');
  await page.getByLabel('提出物・成果物').fill('成果物');
  await page.getByLabel(/^達成条件/).fill('条件');
  await page.getByLabel(/^ポイント数/).fill('10');
  await page.getByLabel('提出期限').fill('2026-12-20');
  await page.getByRole('button', { name: '下書きとして作成' }).click();
  await page.getByRole('button', { name: '担当者に提示する' }).click();
  await switchTo(page, team);
  await page.getByRole('button', { name: '内容を確認しました' }).click();
  await page.getByLabel('作業内容').fill('1回目の提出');
  await page.getByRole('button', { name: '提出する' }).click();

  // 理由なしでは差し戻せず、理由付きで差し戻せる。
  await switchTo(page, owner);
  await page.goto('/rewards');
  await expect(page.getByRole('button', { name: '理由を付けて差し戻し' })).toBeDisabled();
  await page.getByLabel(/^承認のコメント／差し戻しの理由/).fill('達成条件の確認が不足しています');
  await page.getByRole('button', { name: '理由を付けて差し戻し' }).click();
  await expect(page.locator('main')).toContainText('差し戻し');

  // 提示後の条件変更は理由が必須。再確認するまで新条件は適用されない。
  await page.getByRole('button', { name: '条件を変更' }).click();
  await page.getByLabel(/^ポイント数/).fill('30');
  await page.getByLabel('変更理由（必須）').fill('検証項目が増えたため');
  await page.getByRole('button', { name: '変更を提示' }).click();
  await switchTo(page, team);
  await page.goto('/rewards');
  await expect(page.locator('main')).toContainText('本人の確認待ち');
  await expect(page.getByRole('button', { name: '提出する' })).toHaveCount(0);
  await page.getByRole('button', { name: '内容を確認しました' }).click();
  await page.getByLabel('作業内容').fill('2回目の提出');
  await page.getByRole('button', { name: '提出する' }).click();

  // 承認すると、再確認後の30ptが確定する。確定後は訂正だけを記録できる。
  await switchTo(page, owner);
  await page.goto('/rewards');
  await expect(page.locator('main')).toContainText('事前に提示した30ptがそのまま確定します');
  await page.getByRole('button', { name: '承認してポイントを確定' }).click();
  await page.getByRole('button', { name: '訂正を記録' }).first().click();
  await page.getByLabel(/^増減ポイント/).fill('-5');
  await page.getByLabel('理由（必須）').fill('入力時の誤り');
  await page.getByRole('button', { name: '訂正を記録' }).last().click();
  await expect(page.locator('main')).toContainText('訂正 -5pt');
  await switchTo(page, team);
  await page.goto('/profile');
  await expect(page.getByRole('row').filter({ hasText: '青木 海斗' })).toContainText('255pt');
});

test('明細の発行時に、確定ポイントの表示と「その他」（任意）のポイントを加えられる（デモモード）', async ({
  page,
}) => {
  await page.goto('/rewards');
  await switchTo(page, owner);
  await page.getByLabel('工程（中工程）').selectOption('mission-2-3');
  await page.getByRole('combobox', { name: /担当者/ }).selectOption({ label: '青木 海斗' });
  await page.getByLabel('業務内容').fill('作業');
  await page.getByLabel('提出物・成果物').fill('成果物');
  await page.getByLabel(/^達成条件/).fill('条件');
  await page.getByLabel(/^ポイント数/).fill('100');
  await page.getByLabel('提出期限').fill('2026-12-20');
  await page.getByRole('button', { name: '下書きとして作成' }).click();
  await page.getByRole('button', { name: '担当者に提示する' }).click();
  await switchTo(page, team);
  await page.getByRole('button', { name: '内容を確認しました' }).click();
  await page.getByLabel('作業内容').fill('実施しました');
  await page.getByRole('button', { name: '提出する' }).click();
  await switchTo(page, owner);
  await page.getByRole('button', { name: '承認してポイントを確定' }).click();
  await page.goto('/admin');
  await page
    .getByRole('button', { name: /青木 海斗/ })
    .first()
    .click();
  await expect(page.getByText('このポイント：100 pt')).toBeVisible();
  await page.getByLabel('加えるポイント（任意）').fill('30');
  await expect(page.getByRole('button', { name: '明細を発行' })).toBeDisabled();
  await page.getByLabel(/^内容/).fill('追加の再測定');
  await expect(page.getByLabel('支払明細プレビュー')).toContainText('ポイント：合計 130 pt');
  await page.getByRole('button', { name: '明細を発行' }).click();
  await expect(page.getByRole('region', { name: '発行済みの明細' })).toContainText('130 pt');
  await expect(page.getByRole('region', { name: '発行済みの明細' })).toContainText('追加の再測定');
  // PDF出力：印刷用の内容を作って印刷画面を開く（PDFとして保存できる）。
  await page.getByRole('button', { name: 'PDF出力' }).click();
  const frame = page.frameLocator('iframe[aria-hidden="true"]');
  await expect(frame.locator('h1')).toContainText('支払明細書');
  await expect(frame.locator('body')).toContainText('追加の再測定');
});
