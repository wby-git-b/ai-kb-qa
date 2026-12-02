import { NextResponse } from 'next/server';
import {
  setSessionCookie,
  signSession,
  verifyPassword,
} from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function POST(req: Request) {
  const body = (await req.json()) as { email?: string; password?: string };
  const email = (body.email ?? '').trim().toLowerCase();

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !(await verifyPassword(body.password ?? '', user.passwordHash))) {
    return NextResponse.json({ error: '邮箱或密码错误' }, { status: 401 });
  }
  await setSessionCookie(await signSession({ userId: user.id, email: user.email }));
  return NextResponse.json({ id: user.id, email: user.email, name: user.name });
}
