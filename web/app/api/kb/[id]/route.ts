import { NextResponse } from 'next/server';
import { getSessionUser, requireKb, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    const kb = await requireKb(user.userId, id);
    const documents = await prisma.document.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json({ ...kb, documents });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}

export async function PATCH(req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    await requireKb(user.userId, id);
    const body = (await req.json()) as { name?: string; description?: string };
    const kb = await prisma.knowledgeBase.update({
      where: { id },
      data: { name: body.name, description: body.description },
    });
    return NextResponse.json(kb);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}

export async function DELETE(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    await requireKb(user.userId, id);
    await prisma.knowledgeBase.delete({ where: { id } });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}
