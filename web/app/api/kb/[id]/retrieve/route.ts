import { requireKbAccess, requireUser } from '@/lib/auth';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { getServiceConfig } from '@/lib/env';
import { retrieve } from '@/lib/rag/retriever';
import { enforceNamed } from '@/lib/ratelimit';
import { parseJsonBody, retrieveSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * 检索测试台：返回原始 top-k 候选（含相似度分数），不经过 LLM。
 * 供前端调试阈值 / topK / 过滤条件对召回的影响。
 */
export const POST = withRoute(
  'POST /api/kb/:id/retrieve',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const session = await requireUser();
    await enforceNamed('kb:retrieve', session.userId, 'retrieve');
    const { id } = await params;
    const body = await parseJsonBody(req, retrieveSchema);

    await requireKbAccess(session.userId, id, 'viewer');
    const config = getServiceConfig();

    const started = Date.now();
    const chunks = await retrieve(session.userId, body.query, {
      knowledgeBaseId: id,
      topK: body.topK ?? config.RAG_TOP_K,
      minScore: body.minScore ?? 0,
      filename: body.filename || undefined,
      dateFrom: body.dateFrom,
      dateTo: body.dateTo,
    });

    return jsonOk({
      chunks,
      tookMs: Date.now() - started,
      params: {
        topK: body.topK ?? config.RAG_TOP_K,
        minScore: body.minScore ?? 0,
        filename: body.filename ?? null,
        dateFrom: body.dateFrom ?? null,
        dateTo: body.dateTo ?? null,
      },
    });
  },
);
