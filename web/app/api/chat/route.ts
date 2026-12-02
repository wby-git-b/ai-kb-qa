import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  streamText,
  type UIMessage,
} from 'ai';
import { NextResponse } from 'next/server';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { getModel } from '@/lib/llm';
import { rateHit } from '@/lib/redis';
import { buildChatMessages, type ChatTurn } from '@/lib/rag/prompt-builder';
import { retrieve } from '@/lib/rag/retriever';
import type { ChatUIMessage, SourceRef } from '@/lib/types';

export const maxDuration = 120;

/** 从 UIMessage 提取纯文本 */
function textOf(message: UIMessage): string {
  return (message.parts ?? [])
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('')
    .trim();
}

export async function POST(req: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json({ error: '未登录' }, { status: 401 });
  }

  // 限流：每用户 10 次/分钟（Redis 故障时 fail-open）
  const hit = await rateHit(`rl:chat:${user.userId}`, 60);
  if (hit > 10) {
    return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, { status: 429 });
  }

  const body = (await req.json()) as {
    messages: UIMessage[];
    conversationId?: string;
    topK?: number;
  };
  const conversationId = body.conversationId;
  if (!conversationId) {
    return NextResponse.json({ error: '缺少 conversationId' }, { status: 400 });
  }

  const conversation = await prisma.conversation.findFirst({
    where: { id: conversationId, userId: user.userId },
    include: { messages: { orderBy: { createdAt: 'desc' }, take: 6 } },
  });
  if (!conversation) {
    return NextResponse.json({ error: '会话不存在' }, { status: 404 });
  }

  const question = textOf(body.messages[body.messages.length - 1] ?? ({} as UIMessage));
  if (!question) {
    return NextResponse.json({ error: '问题不能为空' }, { status: 400 });
  }

  // 历史（本轮之前的消息）→ 落库用户消息 → 检索
  const history: ChatTurn[] = [...conversation.messages]
    .reverse()
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));

  const userMessage = await prisma.message.create({
    data: { conversationId, role: 'user', content: question },
  });

  const retrieved = await retrieve(user.userId, question, {
    knowledgeBaseId: conversation.knowledgeBaseId ?? undefined,
    topK: body.topK,
  });
  const sources: SourceRef[] = retrieved.map((chunk) => ({
    chunkId: chunk.chunkId,
    documentId: chunk.documentId,
    filename: chunk.filename,
    score: Number(chunk.score.toFixed(4)),
    snippet: chunk.content.slice(0, 120),
    startOffset: chunk.startOffset,
    endOffset: chunk.endOffset,
  }));

  const { system, messages: modelMessages } = buildChatMessages(question, retrieved, history);

  const stream = createUIMessageStream<ChatUIMessage>({
    execute: ({ writer }) => {
      // 引用来源作为 data part 先行下发，前端渲染角标可跳转原文
      writer.write({
        type: 'data-sources',
        id: `sources-${userMessage.id}`,
        data: sources,
      });

      const result = streamText({
        model: getModel(),
        system,
        messages: modelMessages,
        abortSignal: req.signal,
        onFinish: async ({ text }) => {
          if (!text) return;
          await prisma.message.create({
            data: {
              conversationId,
              role: 'assistant',
              content: text,
              sources: sources as object[],
            },
          });
          if (conversation.title === '新会话') {
            await prisma.conversation.update({
              where: { id: conversationId },
              data: { title: question.slice(0, 30) },
            });
          }
        },
      });
      writer.merge(result.toUIMessageStream());
    },
    onError: (err) => {
      console.error('[chat] stream error:', err);
      return err instanceof Error ? err.message : '生成失败';
    },
  });

  return createUIMessageStreamResponse({ stream });
}
