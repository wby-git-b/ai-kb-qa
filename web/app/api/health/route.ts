import { NextResponse } from 'next/server';
import { prisma } from '@/lib/db';
import { redis } from '@/lib/redis';

export const dynamic = 'force-dynamic';

export async function GET() {
  const [db, cache] = await Promise.all([
    prisma.$queryRaw`SELECT 1`.then(
      () => true,
      () => false,
    ),
    redis.ping().then(
      (r) => r === 'PONG',
      () => false,
    ),
  ]);
  return NextResponse.json({
    status: db && cache ? 'ok' : 'degraded',
    db,
    redis: cache,
    timestamp: new Date().toISOString(),
  });
}
