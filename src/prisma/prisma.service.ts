import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';

/**
 * Prisma 封装：应用启动时顺带保证 pgvector 扩展与向量索引存在。
 * vector 列在 schema 中是 Unsupported("vector(384)")，读写需走原生 SQL。
 */
@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(PrismaService.name);

  async onModuleInit() {
    // 惰性连接：不在启动期强制连库，无 DB 时应用仍可起（/health 降级），
    // 首次查询时 PrismaClient 自动连接；pgvector 初始化成功后才会建索引
    await this.ensureVectorSupport();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }

  /** 幂等创建 pgvector 扩展与 HNSW 余弦索引（建表后首次连接时执行） */
  private async ensureVectorSupport() {
    try {
      await this.$executeRawUnsafe(`CREATE EXTENSION IF NOT EXISTS vector`);
      await this.$executeRawUnsafe(`
        CREATE INDEX IF NOT EXISTS "Chunk_embedding_hnsw_idx"
        ON "Chunk" USING hnsw (embedding vector_cosine_ops)
      `);
    } catch (err) {
      // pgvector 不可用时降级为顺序检索（<=> 运算符仍需要扩展，检索会报错并上抛）
      this.logger.warn(`pgvector 初始化失败，向量检索将不可用: ${err}`);
    }
  }
}
