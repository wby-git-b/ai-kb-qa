import { BadRequestError, NotFoundError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { ingestDocument } from '@/lib/rag/ingest';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Params = { params: Promise<{ id: string; docId: string }> };

/**
 * 失败重试：用落库的原文重新分块 + 向量化（editor 及以上）。
 * 幂等：ingestDocument 写入前先清空旧分块，重复点重试不会叠加。
 */
export const POST = withRoute(
  'POST /api/kb/:id/documents/:docId/retry',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id, docId } = await params;
    await requireKbAccess(user.userId, id, 'editor');

    const document = await prisma.document.findFirst({
      where: { id: docId, knowledgeBaseId: id },
    });
    if (!document) throw new NotFoundError('文档不存在');
    if (document.status === 'READY') {
      return jsonOk(document);
    }
    if (!document.content?.trim()) {
      throw new BadRequestError('原文缺失，无法重试，请重新上传', 'content_missing');
    }

    await ingestDocument({ documentId: docId, knowledgeBaseId: id, text: document.content });

    const result = await prisma.document.findUnique({ where: { id: docId } });
    return jsonOk(result);
  },
);
