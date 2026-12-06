import { requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { createKbSchema, parseJsonBody } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/kb', async () => {
  const user = await requireUser();
  // 自己的库 + 共享给自己的库
  const kbs = await prisma.knowledgeBase.findMany({
    where: {
      OR: [{ ownerId: user.userId }, { members: { some: { userId: user.userId } } }],
    },
    orderBy: { createdAt: 'desc' },
    include: {
      _count: { select: { documents: true } },
      members: { where: { userId: user.userId }, select: { role: true } },
    },
  });
  return jsonOk(
    kbs.map(({ members, ...kb }) => ({
      ...kb,
      role: kb.ownerId === user.userId ? 'owner' : members[0]?.role ?? 'viewer',
    })),
  );
});

export const POST = withRoute('POST /api/kb', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const user = await requireUser();
  const body = await parseJsonBody(req, createKbSchema);

  const kb = await prisma.knowledgeBase.create({
    data: { name: body.name, description: body.description, ownerId: user.userId },
  });
  await logActivity({ knowledgeBaseId: kb.id, actorId: user.userId, kind: 'kb_created', target: kb.name });
  return jsonOk(kb, 201);
});
