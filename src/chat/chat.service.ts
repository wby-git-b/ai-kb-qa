import {
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { MessageRole, Prisma } from '@prisma/client';
import {
  ChatMessage,
  LLMProvider,
} from '../llm/llm-provider.interface';
import { LLM_PROVIDER } from '../llm/llm.tokens';
import { PrismaService } from '../prisma/prisma.service';
import { buildChatMessages, RetrievedChunk } from '../rag/prompt-builder';
import { RetrieverService } from '../rag/retriever.service';
import { AskDto, CreateConversationDto } from './dto/chat.dto';

export interface SourceRef {
  chunkId: string;
  documentId: string;
  filename: string;
  score: number;
  snippet: string;
}

export type SseEvent =
  | {
      type: 'meta';
      data: { conversationId: string; userMessageId: string; retrieved: SourceRef[] };
    }
  | { type: 'token'; data: { delta: string } }
  | { type: 'done'; data: { messageId: string | null; elapsedMs: number } }
  | { type: 'error'; data: { message: string } };

@Injectable()
export class ChatService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly retriever: RetrieverService,
    @Inject(LLM_PROVIDER) private readonly llm: LLMProvider,
  ) {}

  create(userId: string, dto: CreateConversationDto) {
    return this.prisma.conversation.create({
      data: {
        userId,
        knowledgeBaseId: dto.knowledgeBaseId,
        title: dto.title ?? '新会话',
      },
    });
  }

  list(userId: string) {
    return this.prisma.conversation.findMany({
      where: { userId },
      orderBy: { updatedAt: 'desc' },
      include: { _count: { select: { messages: true } } },
    });
  }

  async getOne(userId: string, id: string) {
    const conversation = await this.prisma.conversation.findFirst({
      where: { id, userId },
      include: {
        messages: { orderBy: { createdAt: 'asc' } },
      },
    });
    if (!conversation) {
      throw new NotFoundException('会话不存在');
    }
    return conversation;
  }

  async remove(userId: string, id: string) {
    await this.getOne(userId, id);
    await this.prisma.conversation.delete({ where: { id } });
    return { success: true };
  }

  /**
   * 问答编排：存用户消息 → 检索 → 拼 prompt → LLM 流式产出 → 存助手消息。
   * 产出 SSE 事件流；客户端断开（signal abort）时保存已生成的部分内容。
   */
  async *ask(
    userId: string,
    conversationId: string,
    dto: AskDto,
    signal?: AbortSignal,
  ): AsyncGenerator<SseEvent> {
    const started = Date.now();
    const conversation = await this.getOne(userId, conversationId);

    // 历史消息（取创建用户消息之前的最近若干条）
    const historyRows = await this.prisma.message.findMany({
      where: { conversationId },
      orderBy: { createdAt: 'desc' },
      take: 6,
    });
    const history: ChatMessage[] = historyRows
      .reverse()
      .map((m) => ({
        role: m.role === MessageRole.user ? 'user' : 'assistant',
        content: m.content,
      }));

    const userMessage = await this.prisma.message.create({
      data: { conversationId, role: MessageRole.user, content: dto.question },
    });

    const retrieved = await this.retriever.retrieve(
      userId,
      dto.question,
      conversation.knowledgeBaseId ?? undefined,
      dto.topK,
    );
    const sources: SourceRef[] = retrieved.map((chunk) => this.toSourceRef(chunk));

    yield {
      type: 'meta',
      data: { conversationId, userMessageId: userMessage.id, retrieved: sources },
    };

    const messages = buildChatMessages(dto.question, retrieved, history);
    let fullText = '';
    let errorMessage: string | undefined;
    try {
      for await (const token of this.llm.chatStream(messages, { signal })) {
        fullText += token;
        yield { type: 'token', data: { delta: token } };
      }
    } catch (err) {
      errorMessage = err instanceof Error ? err.message : String(err);
    }

    let assistantMessageId: string | null = null;
    if (fullText) {
      const assistantMessage = await this.prisma.message.create({
        data: {
          conversationId,
          role: MessageRole.assistant,
          content: fullText,
          sources: sources as unknown as Prisma.InputJsonValue,
        },
      });
      assistantMessageId = assistantMessage.id;
      // 首次提问用问题前缀自动命名会话
      if (conversation.title === '新会话') {
        await this.prisma.conversation.update({
          where: { id: conversationId },
          data: { title: dto.question.slice(0, 30) },
        });
      }
    }

    if (errorMessage) {
      yield { type: 'error', data: { message: errorMessage } };
    } else {
      yield {
        type: 'done',
        data: { messageId: assistantMessageId, elapsedMs: Date.now() - started },
      };
    }
  }

  private toSourceRef(chunk: RetrievedChunk): SourceRef {
    return {
      chunkId: chunk.chunkId,
      documentId: chunk.documentId,
      filename: chunk.filename,
      score: Number(chunk.score.toFixed(4)),
      snippet: chunk.content.slice(0, 120),
    };
  }
}
