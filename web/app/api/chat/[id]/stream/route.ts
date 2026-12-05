import { requireKbAccess, requireUser } from '@/lib/auth';
import { attachChatStream } from '@/lib/chat-stream-registry';
import { prisma } from '@/lib/db';
import { withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * 断线续传端点：AI SDK useChat(resume) 在断线/重挂载时 GET 此路由，
 * 先重放已产生的回答字节，再跟随直播到流结束（见 lib/chat-stream-registry）。
 */
export const GET = withRoute('GET /api/chat/:id/stream', async (_meta, _req: Request, { params }: Params) => {
  const user = await requireUser();
  const { id } = await params;

  const conversation = await prisma.conversation.findFirst({
    where: { id, userId: user.userId },
    select: { id: true, knowledgeBaseId: true },
  });
  if (!conversation) {
    return new Response(JSON.stringify({ error: '会话不存在', code: 'not_found' }), {
      status: 404,
      headers: { 'content-type': 'application/json' },
    });
  }
  // 与 POST /api/chat 同权：绑定 KB 的成员资格每次复检
  if (conversation.knowledgeBaseId) {
    await requireKbAccess(user.userId, conversation.knowledgeBaseId, 'viewer');
  }

  const stream = attachChatStream(id);
  if (!stream) {
    // 204 = AI SDK 的"无可续传"约定：reconnect 返回 null，客户端安静回到 ready，不弹错误
    return new Response(null, { status: 204 });
  }
  return new Response(stream, {
    headers: {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    },
  });
});
