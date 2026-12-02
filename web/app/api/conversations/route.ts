import { NextResponse } from 'next/server';
import { getSessionUser, requireKb, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

export async function GET() {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const conversations = await prisma.conversation.findMany({
    where: { userId: user.userId },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { messages: true } } },
  });
  return NextResponse.json(conversations);
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const body = (await req.json()) as { knowledgeBaseId?: string; title?: string };
  if (body.knowledgeBaseId) {
    try {
      await requireKb(user.userId, body.knowledgeBaseId);
    } catch (err) {
      return NextResponse.json({ error: (err as Error).message }, { status: 404 });
    }
  }
  const conversation = await prisma.conversation.create({
    data: {
      userId: user.userId,
      knowledgeBaseId: body.knowledgeBaseId,
      title: body.title?.slice(0, 60) || '新会话',
    },
  });
  return NextResponse.json(conversation, { status: 201 });
}
