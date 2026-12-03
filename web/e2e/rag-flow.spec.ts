/**
 * 核心用户旅程（E2E）：
 * 注册 → 建知识库 → 上传文档 → 流式提问 → 引用角标 → 跳原文高亮 → 历史回显。
 * 全程真实浏览器 + 真实服务，验证 cookie 会话与 SSE 链路在真实 HTTP 下可用。
 */
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';

const DOC_CONTENT = `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
审批流程为 3 个工作日内完成，金额超过 5000 元需部门总监审批。
差旅住宿标准为每人每天 200 元，伙食补助每人每天 80 元。`;

function uniqueEmail(): string {
  return `e2e-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
}

async function registerViaUi(page: Page, email: string): Promise<void> {
  await page.goto('/register');
  await page.fill('#email', email);
  await page.fill('#password', 'password-123');
  await page.fill('#name', 'E2E 用户');
  await page.getByRole('button', { name: '注册并登录' }).click();
  await page.waitForURL('**/kb');
}

test('注册 → 建库 → 上传 → 提问 → 引用跳原文高亮 → 历史回显', async ({ page, context }) => {
  const email = uniqueEmail();
  await registerViaUi(page, email);

  // —— 建知识库 ——
  await page.getByPlaceholder('名称，如：产品手册').fill('E2E 制度库');
  await page.getByRole('button', { name: '创建' }).click();
  await page.getByText('E2E 制度库').first().click();
  await page.waitForURL(/\/kb\/[0-9a-f-]+$/);

  // —— 上传文档并入库 ——
  await page.setInputFiles('input[type="file"]', {
    name: '报销制度.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(DOC_CONTENT, 'utf8'),
  });
  await page.getByRole('button', { name: '上传并入库' }).click();
  await expect(page.locator('.status')).toContainText('已入库');
  await expect(page.locator('.title', { hasText: '报销制度.md' })).toBeVisible();

  // —— 新建会话（绑定知识库）→ 提问 ——
  await page.goto('/chat');
  await page.selectOption('select', { label: 'E2E 制度库' });
  await page.getByRole('button', { name: '开始对话' }).click();
  await page.waitForURL(/\/chat\/[0-9a-f-]+$/);

  await page.getByPlaceholder('输入问题，Enter 发送，Shift+Enter 换行').fill(
    '报销单最晚什么时候提交？',
  );
  await page.keyboard.press('Enter');

  // —— 流式回答 + 引用角标 + 来源脚注 ——
  const cite = page.locator('a.cite').first();
  await expect(cite).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('.sources').first()).toContainText('《报销制度.md》');

  // —— 点击引用角标 → 新标签打开原文查看器并高亮 ——
  const [popup] = await Promise.all([context.waitForEvent('page'), cite.click()]);
  await popup.waitForLoadState();
  await expect(popup).toHaveURL(/\/kb\/[0-9a-f-]+\?doc=[0-9a-f-]+&chunk=[0-9a-f-]+/);
  const mark = popup.locator('mark');
  await expect(mark).toBeVisible();
  await expect(mark).toContainText('报销单');
  await expect(popup.getByText('原文：报销制度.md')).toBeVisible();

  // —— 历史回显：刷新会话页，问答与引用都还在 ——
  await page.reload();
  await expect(page.locator('.msg.user', { hasText: '报销单最晚什么时候提交？' })).toBeVisible();
  await expect(page.locator('a.cite').first()).toBeVisible({ timeout: 15_000 });

  // —— 文档列表页同样可按 ?chunk= 直接高亮（引用溯源的另一半） ——
  await popup.reload();
  await expect(popup.locator('mark')).toBeVisible();
});

test('未入库的资料明确回答没找到（不编造）', async ({ page }) => {
  await registerViaUi(page, uniqueEmail());

  await page.goto('/chat');
  await page.getByRole('button', { name: '开始对话' }).click();
  await page.waitForURL(/\/chat\/[0-9a-f-]+$/);

  await page.getByPlaceholder('输入问题，Enter 发送，Shift+Enter 换行').fill(
    '报销单最晚什么时候提交？',
  );
  await page.keyboard.press('Enter');

  await expect(page.getByText('没有找到').first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator('a.cite')).toHaveCount(0);
});
