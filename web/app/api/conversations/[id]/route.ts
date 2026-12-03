import { NotFoundError } from '@ai-kb/core';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/** 默认只返回最近 50 条消息，避免长会话全量拉取 */
const DEFAULT_MESSAGE_LIMIT = 50;
const MAX_MESSAGE_LIMIT = 200;

export const GET = withRoute(
  'GET /api/conversations/:id',
  async (_meta, req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;

    const requested = Number(new URL(req.url).searchParams.get('limit') ?? DEFAULT_MESSAGE_LIMIT);
    const limit = Number.isInteger(requested)
      ? Math.min(Math.max(requested, 1), MAX_MESSAGE_LIMIT)
      : DEFAULT_MESSAGE_LIMIT;

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: user.userId },
      include: {
        messages: { orderBy: { createdAt: 'desc' }, take: limit },
      },
    });
    if (!conversation) throw new NotFoundError('会话不存在');

    return jsonOk({
      ...conversation,
      // 查询用倒序取最近 N 条，返回前恢复正序
      messages: [...conversation.messages].reverse(),
      messageLimit: limit,
    });
  },
);

export const DELETE = withRoute(
  'DELETE /api/conversations/:id',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: user.userId },
    });
    if (!conversation) throw new NotFoundError('会话不存在');

    await prisma.conversation.delete({ where: { id } });
    return jsonOk({ ok: true });
  },
);
