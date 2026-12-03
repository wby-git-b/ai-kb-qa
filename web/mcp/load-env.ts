/**
 * 独立进程的 .env 加载（Next 会自动加载，裸进程不会）。
 * 必须在任何触达 Prisma 的模块之前 import——ESM 按声明顺序执行，
 * PrismaClient 在模块初始化期就需要 DATABASE_URL。
 */
try {
  process.loadEnvFile('.env');
} catch {
  /* .env 不存在（如 CI 由外部注入环境变量） */
}
