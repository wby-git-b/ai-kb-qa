/**
 * 产品闭环页面（E2E）：落地页 / 检索测试台 / 用量统计 / 设置页。
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const DOC_CONTENT = `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
金额超过 5000 元需部门总监审批。`;

function uniqueEmail(): string {
  return `e2e-pp-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
}

async function registerViaUi(page: Page, email: string): Promise<void> {
  await page.goto('/register');
  await page.fill('#email', email);
  await page.fill('#password', 'password-123');
  await page.getByRole('button', { name: '注册并登录' }).click();
  await page.waitForURL('**/kb');
}

test('落地页：未登录可见产品介绍与注册入口', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /一句话问出答案/ })).toBeVisible();
  await expect(page.getByRole('link', { name: '免费开始' })).toBeVisible();
  await expect(page.getByRole('heading', { name: '引用溯源' })).toBeVisible();
});

test('检索测试台 → 统计 → 设置：一条龙', async ({ page }) => {
  await registerViaUi(page, uniqueEmail());

  // 建库 + 上传
  await page.getByPlaceholder('名称，如：产品手册').fill('PP 制度库');
  await page.getByRole('button', { name: '创建' }).click();
  await page.getByText('PP 制度库').first().click();
  await page.waitForURL(/\/kb\/[0-9a-f-]+$/);
  await page.setInputFiles('input[type="file"]', {
    name: '报销制度.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(DOC_CONTENT, 'utf8'),
  });
  await page.getByRole('button', { name: '上传并入库' }).click();
  await expect(page.locator('.status')).toContainText('已入库');

  // 检索测试台：跑查询 → 命中带分数的分块
  await page.getByRole('link', { name: '检索测试台' }).click();
  await page.waitForURL(/\/kb\/[0-9a-f-]+\/playground/);
  await page.getByPlaceholder('输入问题，看会召回哪些片段').fill('报销单什么时候提交');
  await page.getByRole('button', { name: '运行' }).click();
  await expect(page.locator('.chunk-card').first()).toBeVisible({ timeout: 15_000 });
  await expect(page.locator('.score-badge').first()).toContainText('score');
  await expect(page.locator('.chunk-body').first()).toContainText('报销');

  // 用量统计：数据概览出现文档数
  await page.getByRole('link', { name: '统计' }).click();
  await page.waitForURL('**/stats');
  await expect(page.locator('.stat-tile .lbl', { hasText: '文档' }).first()).toBeVisible();
  await expect(page.locator('.bar-row').first()).toBeVisible();

  // 设置页：改昵称 → toast 反馈
  await page.getByRole('link', { name: '设置' }).click();
  await page.waitForURL('**/settings');
  await page.fill('#set-name', 'PP 新昵称');
  await page.getByRole('button', { name: '保存' }).click();
  await expect(page.locator('.toast.ok', { hasText: '昵称已更新' })).toBeVisible();
});
