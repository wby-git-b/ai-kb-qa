import { NextResponse } from 'next/server';
import { getSessionUser, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: user.userId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });
  if (!conversation) {
    return NextResponse.json({ error: '会话不存在' }, { status: 404 });
  }
  return NextResponse.json(conversation);
}

export async function DELETE(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: user.userId },
  });
  if (!conversation) {
    return NextResponse.json({ error: '会话不存在' }, { status: 404 });
  }
  await prisma.conversation.delete({ where: { id } });
  return NextResponse.json({ ok: true });
}
