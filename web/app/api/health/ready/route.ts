import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

/** 就绪探针：DB、pgvector 扩展、Redis 全部可用才 200 */
export const GET = async () => {
  const [db, vector, redisOk] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    ),
    prisma
      .$queryRaw<Array<{ exists: boolean }>>`
        SELECT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'vector') AS exists
      `
      .then((rows) => rows[0]?.exists === true, () => false),
    redis.ping().then(
      (r) => r === 'PONG',
      () => false,
    ),
  ]);

  const ready = db && vector && redisOk;
  return NextResponse.json(
    { status: ready ? 'ready' : 'not_ready', db, pgvector: vector, redis: redisOk },
    { status: ready ? 200 : 503 },
  );
};
