import { NotFoundError } from '@ai-kb/core';
import { requireKb, requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; docId: string }> };

/** 文档详情（含分块与偏移量，供原文查看器高亮跳转） */
export const GET = withRoute(
  'GET /api/kb/:id/documents/:docId',
  async (_meta, _req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id, docId } = await params;
    await requireKb(user.userId, id);

    const document = await prisma.document.findFirst({
      where: { id: docId, knowledgeBaseId: id },
      include: { chunks: { orderBy: { chunkIndex: 'asc' } } },
    });
    if (!document) throw new NotFoundError('文档不存在');
    return jsonOk(document);
  },
);

export const DELETE = withRoute(
  'DELETE /api/kb/:id/documents/:docId',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id, docId } = await params;
    // 删除文档属于写操作：editor 及以上
    await requireKbAccess(user.userId, id, 'editor');

    const document = await prisma.document.findFirst({
      where: { id: docId, knowledgeBaseId: id },
    });
    if (!document) throw new NotFoundError('文档不存在');

    await prisma.document.delete({ where: { id: docId } });
    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: 'doc_deleted',
      target: document.filename,
    });
    return jsonOk({ ok: true });
  },
);
