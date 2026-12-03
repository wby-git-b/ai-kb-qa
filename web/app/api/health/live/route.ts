import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/** 存活探针：进程能响应即 200，不检查外部依赖 */
export const GET = () => NextResponse.json({ status: 'ok' });
