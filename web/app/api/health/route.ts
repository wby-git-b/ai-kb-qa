import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

/**
 * 存活 + 依赖健康。
 * 依赖异常时返回 503（而非 200），便于负载均衡摘流量。
 */
export const GET = async () => {
  const [db, redisOk] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    ),
    redis.ping().then(
      (r) => r === 'PONG',
      () => false,
    ),
  ]);

  const healthy = db && redisOk;
  return NextResponse.json(
    {
      status: healthy ? 'ok' : 'degraded',
      db,
      redis: redisOk,
      timestamp: new Date().toISOString(),
    },
    { status: healthy ? 200 : 503 },
  );
};
