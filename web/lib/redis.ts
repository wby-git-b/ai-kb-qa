import Redis from 'ioredis';

const globalForRedis = globalThis as unknown as { redis?: Redis };

function create(): Redis {
  const client = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', {
    lazyConnect: false,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 200, 5000),
  });
  client.on('error', () => {
    // Redis 故障不阻塞主流程（缓存/限流均降级）
  });
  return client;
}

export const redis = globalForRedis.redis ?? create();

if (process.env.NODE_ENV !== 'production') {
  globalForRedis.redis = redis;
}

export async function cacheGet(key: string): Promise<string | null> {
  try {
    return await redis.get(key);
  } catch {
    return null;
  }
}

export async function cacheSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  try {
    await redis.set(key, value, 'EX', ttlSeconds);
  } catch {
    // 降级：缓存写失败静默
  }
}

/** 固定窗口计数器：返回窗口内第几次命中；Redis 不可用时返回 0（不限流） */
export async function rateHit(key: string, windowSeconds: number): Promise<number> {
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, windowSeconds);
    }
    return count;
  } catch {
    return 0;
  }
}
