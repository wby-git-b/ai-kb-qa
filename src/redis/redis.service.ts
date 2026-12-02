import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

/**
 * Redis 封装：限流计数、embedding 缓存。
 * 所有方法失败时降级（返回 null / false），Redis 故障不阻塞主流程。
 */
@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RedisService.name);
  private client: Redis;

  constructor(private readonly config: ConfigService) {}

  onModuleInit() {
    this.client = new Redis(
      this.config.get<string>('REDIS_URL') ?? 'redis://localhost:6379',
      {
        lazyConnect: false,
        maxRetriesPerRequest: 1,
        retryStrategy: (times) => Math.min(times * 200, 5000),
      },
    );
    this.client.on('error', (err) =>
      this.logger.warn(`Redis 连接异常(不影响主流程): ${err.message}`),
    );
    this.client.on('connect', () => this.logger.log('Redis 已连接'));
  }

  async onModuleDestroy() {
    await this.client?.quit().catch(() => undefined);
  }

  async get(key: string): Promise<string | null> {
    try {
      return await this.client.get(key);
    } catch {
      return null;
    }
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    try {
      if (ttlSeconds) {
        await this.client.set(key, value, 'EX', ttlSeconds);
      } else {
        await this.client.set(key, value);
      }
    } catch {
      // 降级：缓存写失败静默
    }
  }

  /**
   * 固定窗口计数器：返回当前窗口内第几次调用。
   * Redis 不可用时返回 0（视为不限流）。
   */
  async hit(key: string, windowSeconds: number): Promise<number> {
    try {
      const count = await this.client.incr(key);
      if (count === 1) {
        await this.client.expire(key, windowSeconds);
      }
      return count;
    } catch {
      return 0;
    }
  }

  async ping(): Promise<boolean> {
    try {
      return (await this.client.ping()) === 'PONG';
    } catch {
      return false;
    }
  }
}
