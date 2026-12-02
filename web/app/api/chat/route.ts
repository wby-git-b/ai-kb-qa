import {
  createUIMessageStream,
  createUIMessageStreamResponse,
  stepCountIs,
  streamText,
  tool,
  type UIMessage,
} from 'ai';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { getModel } from '@/lib/llm';
import { rateHit } from '@/lib/redis';
import { buildChatMessages, type ChatTurn } from '@/lib/rag/prompt-builder';
import { retrieve, type RetrieveFilters } from '@/lib/rag/retriever';
import type { ChatUIMessage, SourceRef } from '@/lib/types';

export const maxDuration = 120;

const AGENTIC_SYSTEM =
  '你是企业知识库问答助手。你有 search_knowledge 工具可在知识库中检索资料。\n' +
  '规则：\n' +
  '1. 先调用工具检索与问题相关的资料（可按文件名/日期过滤，一次不足可换关键词多次检索），然后回答。\n' +
  '2. 仅依据工具返回的资料回答，句末标注引用编号【n】（n 为工具返回资料的序号）。\n' +
  '3. 资料不足以回答时，明确说明"知识库中没有找到相关资料"，不要编造。\n' +
  '4. 回答使用简洁书面语，不要使用 emoji 表情符号。';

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

  const hit = await rateHit(`rl:chat:${user.userId}`, 60);
  if (hit > 10) {
    return NextResponse.json({ error: '请求过于频繁，请稍后再试' }, { status: 429 });
  }

  const body = (await req.json()) as {
    messages: UIMessage[];
    conversationId?: string;
    topK?: number;
    /** rag = 经典预检索；agentic = 工具调用（默认：有真实 Key 时启用） */
    mode?: 'rag' | 'agentic';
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

  const history: ChatTurn[] = [...conversation.messages]
    .reverse()
    .map((m) => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.content }));

  const userMessage = await prisma.message.create({
    data: { conversationId, role: 'user', content: question },
  });

  const useAgentic =
    body.mode === 'agentic' ||
    (body.mode !== 'rag' && !!process.env.OPENAI_API_KEY);

  const stream = createUIMessageStream<ChatUIMessage>({
    execute: async ({ writer }) => {
      // —— 引用收集器：两种模式统一编号【n】——
      const allSources: SourceRef[] = [];
      const pushSources = (chunks: Awaited<ReturnType<typeof retrieve>>) => {
        const refs = chunks.map((chunk) => ({
          chunkId: chunk.chunkId,
          documentId: chunk.documentId,
          filename: chunk.filename,
          score: Number(chunk.score.toFixed(4)),
          snippet: chunk.content.slice(0, 120),
          startOffset: chunk.startOffset,
          endOffset: chunk.endOffset,
        }));
        allSources.push(...refs);
        return refs;
      };

      if (useAgentic) {
        // ============ agentic 模式：模型自主检索（工具调用，可按文件名/日期过滤）============
        const searchTool = tool({
          description:
            '在知识库中检索与问题相关的资料片段，返回带序号的资料列表。' +
            '可用 filename（文件名模糊匹配，如"报销"或"docs/"）与 dateFrom/dateTo（YYYY-MM-DD）过滤。',
          inputSchema: z.object({
            query: z.string().describe('检索关键词或问题'),
            filename: z.string().optional().describe('按文件名模糊过滤'),
            dateFrom: z.string().optional().describe('起始日期 YYYY-MM-DD'),
            dateTo: z.string().optional().describe('结束日期 YYYY-MM-DD'),
          }),
          execute: async (args) => {
            const filters: RetrieveFilters = {
              filename: args.filename,
              dateFrom: args.dateFrom,
              dateTo: args.dateTo,
              topK: body.topK,
            };
            const chunks = await retrieve(user.userId, args.query, filters);
            // 序号按全局收集器位置连续编号，回答里的【n】直接对应 allSources[n-1]
            const start = allSources.length;
            const refs = pushSources(chunks);
            return {
              count: refs.length,
              sources: chunks.map((chunk, i) => ({
                n: start + i + 1,
                filename: chunk.filename,
                content: chunk.content,
                score: Number(chunk.score.toFixed(4)),
              })),
              hint: refs.length === 0 ? '无命中，可换关键词或放宽过滤条件' : '请按 n 序号标注引用【n】',
            };
          },
        });

        const result = streamText({
          model: getModel(),
          system: AGENTIC_SYSTEM,
          messages: buildChatMessages(question, [], history).messages,
          tools: { search_knowledge: searchTool },
          stopWhen: stepCountIs(5),
          abortSignal: req.signal,
        });
        writer.merge(result.toUIMessageStream());
        const text = await result.text;
        if (allSources.length > 0) {
          writer.write({ type: 'data-sources', id: `sources-${userMessage.id}`, data: allSources });
        }
        await persistAnswer(conversationId, userMessage.id, question, text, allSources);
      } else {
        // ============ 经典 RAG 模式：预检索 → 拼 Prompt → 流式生成（Mock 模型走此路）============
        const retrieved = await retrieve(user.userId, question, {
          knowledgeBaseId: conversation.knowledgeBaseId ?? undefined,
          topK: body.topK,
        });
        const sources = pushSources(retrieved);
        writer.write({ type: 'data-sources', id: `sources-${userMessage.id}`, data: sources });

        const { system, messages: modelMessages } = buildChatMessages(question, retrieved, history);
        const result = streamText({
          model: getModel(),
          system,
          messages: modelMessages,
          abortSignal: req.signal,
        });
        writer.merge(result.toUIMessageStream());
        const text = await result.text;
        await persistAnswer(conversationId, userMessage.id, question, text, sources);
      }
    },
    onError: (err) => {
      console.error('[chat] stream error:', err);
      return err instanceof Error ? err.message : '生成失败';
    },
  });

  return createUIMessageStreamResponse({ stream });
}

async function persistAnswer(
  conversationId: string,
  userMessageId: string,
  question: string,
  text: string,
  sources: SourceRef[],
) {
  if (!text) return;
  await prisma.message.create({
    data: {
      conversationId,
      role: 'assistant',
      content: text,
      sources: sources as object[],
    },
  });
  const conversation = await prisma.conversation.findUnique({ where: { id: conversationId } });
  if (conversation?.title === '新会话') {
    await prisma.conversation.update({
      where: { id: conversationId },
      data: { title: question.slice(0, 30) },
    });
  }
}
