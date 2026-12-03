import { defineConfig } from '@playwright/test';
import {
  TEST_AUTH_SECRET,
  TEST_DATABASE_URL,
  TEST_REDIS_URL,
} from './test/helpers/test-env';

const PORT = 3100;

/**
 * E2E：真实浏览器 + 真实 next start 服务，跑「注册 → 建库 → 上传 → 提问 → 引用跳原文」全链路。
 * 与集成测试共用 aikb_test 库；LLM/向量固定 mock，用例可离线重复。
 * 运行前需 `npm run build`（webServer 直接 next start 产物）。
 */
export default defineConfig({
  testDir: './e2e',
  globalSetup: './e2e/global-setup.ts',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  // 共享测试库 + 同一浏览器上下文语义，串行执行
  workers: 1,
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: {
    command: 'npm run e2e:server',
    port: PORT,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      ...process.env,
      // next start 默认 production：cookie 带 Secure；Chromium 对 localhost 放行
      NODE_ENV: 'production',
      DATABASE_URL: TEST_DATABASE_URL,
      REDIS_URL: TEST_REDIS_URL,
      AUTH_SECRET: TEST_AUTH_SECRET,
      // 清空真实 Key，强制 mock LLM + mock 向量（不覆盖 web/.env 的其它无关项）
      OPENAI_API_KEY: '',
      EMBEDDING_PROVIDER: 'mock',
      EMBEDDING_DIM: '1536',
    },
  },
});
