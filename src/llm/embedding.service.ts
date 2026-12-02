import { Inject, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash } from 'crypto';
import { RedisService } from '../redis/redis.service';
import { EmbeddingProvider } from './embedding-provider.interface';
import { EMBEDDING_PROVIDER } from './llm.tokens';

const CACHE_TTL_SECONDS = 7 * 24 * 3600;

/** 带 Redis 缓存的 embedding 包装：同文本 7 天内不重复调用上游 */
@Injectable()
export class EmbeddingService implements OnModuleInit {
  private readonly logger = new Logger(EmbeddingService.name);
  private readonly expectedDim: number;

  constructor(
    @Inject(EMBEDDING_PROVIDER) private readonly provider: EmbeddingProvider,
    private readonly redis: RedisService,
    config: ConfigService,
  ) {
    this.expectedDim = Number(config.get('EMBEDDING_DIM') ?? 1536);
  }

  onModuleInit() {
    if (this.provider.dimensions !== this.expectedDim) {
      throw new Error(
        `Embedding 维度不一致：provider(${this.provider.name})=${this.provider.dimensions}，` +
          `EMBEDDING_DIM=${this.expectedDim}，schema 中 vector 列固定 1536`,
      );
    }
    this.logger.log(`Embedding provider: ${this.provider.name} (dim=${this.provider.dimensions})`);
  }

  async embedTexts(texts: string[]): Promise<number[][]> {
    const cached: Array<number[] | null> = await Promise.all(
      texts.map(async (text) => {
        const raw = await this.redis.get(this.cacheKey(text));
        return raw ? (JSON.parse(raw) as number[]) : null;
      }),
    );

    const missingIndexes: number[] = [];
    const missingTexts: string[] = [];
    cached.forEach((vec, i) => {
      if (vec === null) {
        missingIndexes.push(i);
        missingTexts.push(texts[i]);
      }
    });

    if (missingTexts.length > 0) {
      const fresh = await this.provider.embed(missingTexts);
      await Promise.all(
        missingIndexes.map((idx, i) =>
          this.redis.set(
            this.cacheKey(texts[idx]),
            JSON.stringify(fresh[i]),
            CACHE_TTL_SECONDS,
          ),
        ),
      );
      missingIndexes.forEach((idx, i) => {
        cached[idx] = fresh[i];
      });
    }

    return cached as number[][];
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vec] = await this.embedTexts([text]);
    return vec;
  }

  private cacheKey(text: string): string {
    const hash = createHash('sha256')
      .update(`${this.provider.name}:${this.provider.dimensions}:${text}`)
      .digest('hex');
    return `emb:${hash}`;
  }
}
