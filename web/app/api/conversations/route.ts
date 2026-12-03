import { requireKb, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { createConversationSchema, parseJsonBody } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/conversations', async () => {
  const user = await requireUser();
  const conversations = await prisma.conversation.findMany({
    where: { userId: user.userId },
    orderBy: { updatedAt: 'desc' },
    include: { _count: { select: { messages: true } } },
  });
  return jsonOk(conversations);
});

export const POST = withRoute('POST /api/conversations', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const user = await requireUser();
  const body = await parseJsonBody(req, createConversationSchema);

  if (body.knowledgeBaseId) {
    await requireKb(user.userId, body.knowledgeBaseId);
  }

  const conversation = await prisma.conversation.create({
    data: {
      userId: user.userId,
      knowledgeBaseId: body.knowledgeBaseId,
      title: body.title || '新会话',
    },
  });
  return jsonOk(conversation, 201);
});
