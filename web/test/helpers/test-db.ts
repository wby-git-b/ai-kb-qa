/**
 * 测试库准备：创建 aikb_test（幂等）+ 跑 Prisma 迁移 + 清空数据。
 * vitest 集成测试与 Playwright E2E 的 globalSetup 共用。
 */
import { execFileSync } from 'node:child_process';
import { PrismaClient } from '@prisma/client';
import Redis from 'ioredis';
import {
  ADMIN_DATABASE_URL,
  TEST_DATABASE_URL,
  TEST_DB_NAME,
  TEST_REDIS_URL,
} from './test-env';

// vitest 与 Playwright 都从 web/ 目录启动（npm scripts 保证），不再用 import.meta
// （Playwright 的 TS 装载器按 CJS 编译，import.meta 会直接语法报错）
const webRoot = process.cwd();

/** 幂等创建测试库 */
export async function ensureTestDatabase(): Promise<void> {
  const admin = new PrismaClient({
    datasourceUrl: ADMIN_DATABASE_URL,
  });
  try {
    const rows = await admin.$queryRawUnsafe<Array<{ count: number }>>(
      `SELECT count(*)::int AS count FROM pg_database WHERE datname = '${TEST_DB_NAME}'`,
    );
    if (rows[0]?.count === 0) {
      await admin.$executeRawUnsafe(`CREATE DATABASE "${TEST_DB_NAME}"`);
    }
  } finally {
    await admin.$disconnect();
  }
}

/** 把 schema 迁移到测试库（pgvector 扩展与 HNSW 索引都在迁移里） */
export function deployTestMigrations(): void {
  execFileSync('npx', ['prisma', 'migrate', 'deploy'], {
    cwd: webRoot,
    env: { ...process.env, DATABASE_URL: TEST_DATABASE_URL },
    stdio: 'pipe',
    shell: true,
  });
}

/** 清空测试库全部业务表（级联），用例间隔离 */
export async function truncateTestDatabase(): Promise<void> {
  const prisma = new PrismaClient({ datasourceUrl: TEST_DATABASE_URL });
  try {
    await prisma.$executeRawUnsafe(
      'TRUNCATE TABLE "Message", "Conversation", "Chunk", "Document", "Invitation", "Activity", "ApiKey", "KnowledgeBase", "RefreshToken", "User" CASCADE',
    );
  } finally {
    await prisma.$disconnect();
  }
}

/** 清空 Redis 测试库（db1）：限流计数 / 并发闸门 / 向量缓存全部重置 */
export async function flushTestRedis(): Promise<void> {
  const redis = new Redis(TEST_REDIS_URL, { maxRetriesPerRequest: 1, lazyConnect: true });
  try {
    await redis.connect();
    await redis.flushdb();
  } finally {
    redis.disconnect();
  }
}

/** globalSetup 入口：建库 + 迁移 + 清空状态 */
export async function prepareTestEnvironment(): Promise<void> {
  await ensureTestDatabase();
  deployTestMigrations();
  await truncateTestDatabase();
  await flushTestRedis();
}
