import { test as base, expect } from '@playwright/test';

/**
 * E2E 公共夹具：给每个用例一个独立的伪造客户端 IP（x-forwarded-for），
 * 避免整套用例共享同一个 IP 时撞上注册/登录的 IP 限流（产品行为本身是对的）。
 */
export const test = base.extend({
  page: async ({ page }, use, testInfo) => {
    const ip = `10.77.${(testInfo.workerIndex % 200) + 1}.${(Math.floor(Math.random() * 200) + 2)}`;
    await page.route('**/api/**', (route) =>
      route.continue({
        headers: { ...route.request().headers(), 'x-forwarded-for': ip },
      }),
    );
    await use(page);
  },
});

export { expect };
