import { NextResponse } from 'next/server';
import { getSessionUser, requireKb, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; docId: string }> };

/** 文档详情（含分块与偏移量，供原文查看器高亮跳转） */
export async function GET(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id, docId } = await params;
  try {
    await requireKb(user.userId, id);
    const document = await prisma.document.findFirst({
      where: { id: docId, knowledgeBaseId: id },
      include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
    });
    if (!document) {
      return NextResponse.json({ error: '文档不存在' }, { status: 404 });
    }
    return NextResponse.json(document);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id, docId } = await params;
  try {
    await requireKb(user.userId, id);
    const document = await prisma.document.findFirst({
      where: { id: docId, knowledgeBaseId: id },
    });
    if (!document) {
      return NextResponse.json({ error: '文档不存在' }, { status: 404 });
    }
    await prisma.document.delete({ where: { id: docId } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}
