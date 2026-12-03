/**
 * 文档管理（E2E）：批量上传 + 同名替换（增量更新）。
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

function uniqueEmail(): string {
  return `e2e-doc-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
}

async function registerAndCreateKb(page: Page, kbName: string): Promise<void> {
  await page.goto('/register');
  await page.fill('#email', uniqueEmail());
  await page.fill('#password', 'password-123');
  await page.getByRole('button', { name: '注册并登录' }).click();
  await page.waitForURL('**/kb');

  await page.getByPlaceholder('名称，如：产品手册').fill(kbName);
  await page.getByRole('button', { name: '创建' }).click();
  await page.getByText(kbName).first().click();
  await page.waitForURL(/\/kb\/[0-9a-f-]+$/);
}

test('多文件批量上传一次入库', async ({ page }) => {
  await registerAndCreateKb(page, 'E2E 批量库');

  await page.setInputFiles('input[type="file"]', [
    { name: '报销制度.md', mimeType: 'text/markdown', buffer: Buffer.from('# 报销\n\n报销单每月 25 日前提交。') },
    { name: '设备领用.md', mimeType: 'text/markdown', buffer: Buffer.from('# 设备\n\n电脑入职当日发放。') },
  ]);
  await expect(page.locator('.inline', { hasText: '上传并入库' })).toContainText('2 个文件');
  await page.getByRole('button', { name: /上传并入库/ }).click();

  await expect(page.locator('.status')).toContainText('报销制度.md 已入库');
  await expect(page.locator('.status')).toContainText('设备领用.md 已入库');
  await expect(page.locator('.title', { hasText: '报销制度.md' })).toBeVisible();
  await expect(page.locator('.title', { hasText: '设备领用.md' })).toBeVisible();
});

test('同名文件重传自动替换旧版', async ({ page }) => {
  await registerAndCreateKb(page, 'E2E 替换库');

  for (const content of ['# 制度\n\n旧版：10 日前提交。', '# 制度\n\n新版：25 日前提交。']) {
    await page.setInputFiles('input[type="file"]', {
      name: '制度.md',
      mimeType: 'text/markdown',
      buffer: Buffer.from(content),
    });
    await page.getByRole('button', { name: '上传并入库' }).click();
    await expect(page.locator('.status')).toContainText('已入库');
  }

  // 列表只剩一份，且是新版
  await expect(page.locator('.title', { hasText: '制度.md' })).toHaveCount(1);
  await page.locator('.title', { hasText: '制度.md' }).click();
  await expect(page.locator('.viewer pre')).toContainText('25 日前提交');
});
