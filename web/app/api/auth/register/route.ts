import { NextResponse } from 'next/server';
import { hashPassword, setSessionCookie, signSession } from '@/lib/auth';
import { prisma } from '@/lib/db';

export async function POST(req: Request) {
  const body = (await req.json()) as { email?: string; password?: string; name?: string };
  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) {
    return NextResponse.json({ error: '邮箱格式不正确' }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json({ error: '密码至少 8 位' }, { status: 400 });
  }
  const exists = await prisma.user.findUnique({ where: { email } });
  if (exists) {
    return NextResponse.json({ error: '该邮箱已注册' }, { status: 409 });
  }

  const user = await prisma.user.create({
    data: { email, passwordHash: await hashPassword(password), name: body.name },
  });
  await setSessionCookie(await signSession({ userId: user.id, email: user.email }));
  return NextResponse.json({ id: user.id, email: user.email, name: user.name });
}
