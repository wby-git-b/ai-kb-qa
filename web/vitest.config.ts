import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const webRoot = fileURLToPath(new URL('./', import.meta.url));
const repoRoot = fileURLToPath(new URL('../', import.meta.url));

export default defineConfig({
  resolve: {
    alias: { '@': webRoot },
  },
  server: {
    // @ai-kb/core 是仓库内的 file: 依赖（symlink 到 ../packages/core），需放行读取
    fs: { allow: [webRoot, repoRoot] },
  },
  test: {
    environment: 'node',
    include: ['test/**/*.spec.ts'],
    // 集成测试（连真实 PG/Redis）走 vitest.integration.config.ts
    exclude: ['test/integration/**', 'node_modules/**'],
    reporters: ['default'],
  },
});
