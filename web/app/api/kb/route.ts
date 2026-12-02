import { NextResponse } from 'next/server';
import { getSessionUser, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const kbs = await prisma.knowledgeBase.findMany({
    where: { ownerId: user.userId },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { documents: true } } },
  });
  return NextResponse.json(kbs);
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json()) as { name?: string; description?: string };
  const name = (body.name ?? '').trim();
  if (!name || name.length > 64) {
    return NextResponse.json({ error: '名称必填且不超过 64 字' }, { status: 400 });
  }
  const kb = await prisma.knowledgeBase.create({
    data: { name, description: body.description, ownerId: user.userId },
  });
  return NextResponse.json(kb, { status: 201 });
}
