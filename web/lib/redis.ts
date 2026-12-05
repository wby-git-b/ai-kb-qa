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
