/**
 * 集成 / E2E 测试环境：独立测试库（aikb_test）+ Redis db1，
 * 与本地开发库 aikb 隔离，测试可随时 truncate，不影响开发数据。
 */

export const TEST_DB_NAME = 'aikb_test';

/** 管理库（用于 CREATE DATABASE），固定连 postgres 库 */
export const ADMIN_DATABASE_URL =
  process.env.TEST_ADMIN_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5432/postgres?schema=public';

export const TEST_DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://postgres:postgres@localhost:5432/aikb_test?schema=public';

export const TEST_REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';

/** >=32 字符且非示例值，能通过生产级弱密钥校验 */
export const TEST_AUTH_SECRET = 'integration-test-secret-0123456789abcdef';

/**
 * 注入测试环境变量。
 * 必须在任何 app 模块（prisma / env）被 import 之前执行（setupFiles 保证时序）。
 * OPENAI_API_KEY 显式清空：强制 mock LLM + mock 向量，测试可离线重复。
 */
export function applyTestEnv(): void {
  // NODE_ENV 由 vitest 设置为 test（类型上只读，不在此赋值）
  process.env.DATABASE_URL = TEST_DATABASE_URL;
  process.env.REDIS_URL = TEST_REDIS_URL;
  process.env.AUTH_SECRET = TEST_AUTH_SECRET;
  process.env.OPENAI_API_KEY = '';
  process.env.OPENAI_BASE_URL = process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1';
  process.env.LLM_MODEL = process.env.LLM_MODEL ?? 'gpt-4o-mini';
  process.env.EMBEDDING_PROVIDER = 'mock';
  process.env.EMBEDDING_DIM = '1536';
  process.env.RAG_TOP_K = '4';
  process.env.RAG_MIN_SCORE = '0';
}
