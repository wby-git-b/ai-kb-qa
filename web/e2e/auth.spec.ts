/**
 * 会话链路（E2E）：注册/登录/登出 + 未登录访问被拦截。
 * 真实浏览器 cookie（httpOnly / Secure / path 作用域）在此链路里真实生效。
 */
import { expect, test } from './fixtures';

function uniqueEmail(): string {
  return `e2e-auth-${Date.now()}-${Math.floor(Math.random() * 1e6)}@test.local`;
}

test('注册 → 登出 → 重新登录', async ({ page }) => {
  const email = uniqueEmail();

  // 注册并登录
  await page.goto('/register');
  await page.fill('#email', email);
  await page.fill('#password', 'password-123');
  await page.getByRole('button', { name: '注册并登录' }).click();
  await page.waitForURL('**/kb');
  await expect(page.locator('.topbar')).toContainText(email);

  // 登出 → 回登录页
  await page.getByRole('button', { name: '退出' }).click();
  await page.waitForURL('**/login');

  // 登出后受保护页面被拦截回登录页（路由守卫会带 ?next= 回跳参数）
  await page.goto('/kb');
  await page.waitForURL(/\/login(\?.*)?$/);

  // 重新登录成功
  await page.fill('#email', email);
  await page.fill('#password', 'password-123');
  await page.getByRole('button', { name: '登录' }).click();
  await page.waitForURL('**/kb');
  await expect(page.locator('.topbar')).toContainText(email);
});

test('密码错误提示统一文案', async ({ page }) => {
  const email = uniqueEmail();

  await page.goto('/register');
  await page.fill('#email', email);
  await page.fill('#password', 'password-123');
  await page.getByRole('button', { name: '注册并登录' }).click();
  await page.waitForURL('**/kb');

  // 已登录时 /login 会被路由守卫送回 /kb，先退出再试错误密码
  await page.getByRole('button', { name: '退出' }).click();
  await page.waitForURL('**/login');
  await page.fill('#email', email);
  await page.fill('#password', 'wrong-password');
  await page.getByRole('button', { name: '登录' }).click();

  await expect(page.locator('.status.err')).toContainText('邮箱或密码错误');
});

test('未登录直接访问 /chat 被拦截', async ({ page }) => {
  await page.goto('/chat');
  await page.waitForURL(/\/login(\?.*)?$/);
});
