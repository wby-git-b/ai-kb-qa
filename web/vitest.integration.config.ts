import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const webRoot = fileURLToPath(new URL('./', import.meta.url));
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

/**
 * 集成测试：进程内调 route handler，连真实 pgvector（aikb_test）与 Redis（db1）。
 * 与单元测试（vitest.config.ts）分配置运行——单测零外部依赖、秒级，
 * 集成测试需要 docker compose 里的 postgres / redis 在线。
 */
export default defineConfig({
  resolve: {
    alias: { '@': webRoot },
  },
  server: {
    fs: { allow: [webRoot, repoRoot] },
  },
  test: {
    environment: 'node',
    include: ['test/integration/**/*.spec.ts'],
    globalSetup: ['./test/integration/global-setup.ts'],
    setupFiles: ['./test/integration/setup.ts'],
    // 共享同一个测试库，串行执行避免用例间互相 truncate
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 60_000,
    reporters: ['default'],
  },
});
