import { NotFoundError } from '@ai-kb/core';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { parseJsonBody, updateConversationSchema } from '@/lib/validation';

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
    const url = new URL(req.url);

    const requested = Number(url.searchParams.get('limit') ?? DEFAULT_MESSAGE_LIMIT);
    const limit = Number.isInteger(requested)
      ? Math.min(Math.max(requested, 1), MAX_MESSAGE_LIMIT)
      : DEFAULT_MESSAGE_LIMIT;

    // before=<messageId>：向前翻页（加载更早消息），锚点消息不包含在结果里
    const before = url.searchParams.get('before');
    const anchor = before
      ? await prisma.message.findFirst({ where: { id: before, conversationId: id } })
      : null;
    if (before && !anchor) throw new NotFoundError('锚点消息不存在');

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: user.userId },
      include: {
        messages: {
          // id 次级排序保证游标翻页稳定（同一毫秒创建的消息不乱序）
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          take: limit,
          ...(anchor ? { skip: 1, cursor: { id: anchor.id } } : {}),
        },
      },
    });
    if (!conversation) throw new NotFoundError('会话不存在');

    const messages = [...conversation.messages].reverse();
    return jsonOk({
      ...conversation,
      // 查询用倒序取最近 N 条，返回前恢复正序
      messages,
      messageLimit: limit,
      hasMore: messages.length === limit,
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

export const PATCH = withRoute(
  'PATCH /api/conversations/:id',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;
    const body = await parseJsonBody(req, updateConversationSchema);

    const conversation = await prisma.conversation.findFirst({
      where: { id, userId: user.userId },
    });
    if (!conversation) throw new NotFoundError('会话不存在');

    const updated = await prisma.conversation.update({
      where: { id },
      data: { title: body.title },
    });
    return jsonOk(updated);
  },
);
