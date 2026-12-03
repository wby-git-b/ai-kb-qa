import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { createKbSchema, parseJsonBody } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/kb', async () => {
  const user = await requireUser();
  const kbs = await prisma.knowledgeBase.findMany({
    where: { ownerId: user.userId },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { documents: true } } },
  });
  return jsonOk(kbs);
});

export const POST = withRoute('POST /api/kb', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const user = await requireUser();
  const body = await parseJsonBody(req, createKbSchema);

  const kb = await prisma.knowledgeBase.create({
    data: { name: body.name, description: body.description, ownerId: user.userId },
  });
  return jsonOk(kb, 201);
});
