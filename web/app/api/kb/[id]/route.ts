import { requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { parseJsonBody, updateKbSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

export const GET = withRoute(
  'GET /api/kb/:id',
  async (_meta, _req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;
    const { kb, role } = await requireKbAccess(user.userId, id, 'viewer');
    // 列表只回元数据：content 全文走文档详情接口
    const documents = await prisma.document.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        knowledgeBaseId: true,
        filename: true,
        mimeType: true,
        sizeBytes: true,
        source: true,
        sourceUrl: true,
        status: true,
        errorMessage: true,
        chunkCount: true,
        createdAt: true,
      },
    });
    return jsonOk({ ...kb, role, documents });
  },
);

export const PATCH = withRoute(
  'PATCH /api/kb/:id',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;
    const { kb: before } = await requireKbAccess(user.userId, id, 'owner');

    const body = await parseJsonBody(req, updateKbSchema);
    const kb = await prisma.knowledgeBase.update({
      where: { id },
      data: { name: body.name, description: body.description },
    });
    // 只改描述不算改名；名字变了才留痕（旧名 → 新名）
    if (body.name && body.name !== before.name) {
      await logActivity({
        knowledgeBaseId: id,
        actorId: user.userId,
        kind: 'kb_renamed',
        target: kb.name,
        detail: `${before.name} → ${kb.name}`,
      });
    }
    return jsonOk(kb);
  },
);

export const DELETE = withRoute(
  'DELETE /api/kb/:id',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;
    await requireKbAccess(user.userId, id, 'owner');
    await prisma.knowledgeBase.delete({ where: { id } });
    return jsonOk({ ok: true });
  },
);
