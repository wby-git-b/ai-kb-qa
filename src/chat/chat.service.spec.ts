import { jest } from '@jest/globals';
import { ChatService, SseEvent } from './chat.service';

// 宽松 mock 工厂：绕开 fn() 默认推断出的 never 参数
const fn = () => jest.fn<(...args: any[]) => any>();
type AnyMock = ReturnType<typeof fn>;

describe('ChatService.ask', () => {
  let service: ChatService;
  let prisma: {
    conversation: { findFirst: AnyMock; update: AnyMock };
    message: { findMany: AnyMock; create: AnyMock };
  };
  let retriever: { retrieve: AnyMock };
  let llm: {
    chatStream: AnyMock;
    name: string;
  };

  const conversation = {
    id: 'conv1',
    userId: 'u1',
    knowledgeBaseId: null,
    title: '新会话',
  };

  beforeEach(() => {
    prisma = {
      conversation: {
        findFirst: fn().mockResolvedValue(conversation),
        update: fn().mockResolvedValue({}),
      },
      message: {
        findMany: fn().mockResolvedValue([]),
        create: fn()
          .mockResolvedValueOnce({ id: 'msg-user' })
          .mockResolvedValueOnce({ id: 'msg-assistant' }),
      },
    };
    retriever = {
      retrieve: fn().mockResolvedValue([
        {
          chunkId: 'c1',
          documentId: 'd1',
          filename: 'guide.md',
          chunkIndex: 0,
          content: '参考内容',
          score: 0.88,
        },
      ]),
    };
    llm = {
      name: 'mock',
      chatStream: fn().mockImplementation(async function* () {
        yield '你好';
        yield '，世界';
      }),
    };
    service = new ChatService(prisma as never, retriever as never, llm as never);
  });

  async function collect(gen: AsyncGenerator<SseEvent>): Promise<SseEvent[]> {
    const events: SseEvent[] = [];
    for await (const e of gen) {
      events.push(e);
    }
    return events;
  }

  it('事件顺序：meta → token* → done，助手消息带来源落库', async () => {
    const events = await collect(service.ask('u1', 'conv1', { question: '问题A' }));

    expect(events.map((e) => e.type)).toEqual(['meta', 'token', 'token', 'done']);
    const meta = events[0] as Extract<SseEvent, { type: 'meta' }>;
    expect(meta.data.retrieved[0]).toMatchObject({
      filename: 'guide.md',
      score: 0.88,
    });

    const done = events[events.length - 1] as Extract<SseEvent, { type: 'done' }>;
    expect(done.data.messageId).toBe('msg-assistant');

    // 用户消息 + 助手消息各落库一次
    expect(prisma.message.create).toHaveBeenCalledTimes(2);
    const assistantCall = prisma.message.create.mock.calls[1][0].data;
    expect(assistantCall.content).toBe('你好，世界');
    expect(assistantCall.sources[0].filename).toBe('guide.md');

    // 首问自动命名会话
    expect(prisma.conversation.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { title: '问题A' } }),
    );
  });

  it('LLM 中途报错：产出 error 事件，部分内容仍落库', async () => {
    llm.chatStream.mockImplementation(async function* () {
      yield '部分';
      throw new Error('llm exploded');
    });
    const events = await collect(service.ask('u1', 'conv1', { question: 'q' }));
    expect(events.map((e) => e.type)).toEqual(['meta', 'token', 'error']);
    const assistantCall = prisma.message.create.mock.calls[1][0].data;
    expect(assistantCall.content).toBe('部分');
  });

  it('会话不存在：抛 NotFound', async () => {
    prisma.conversation.findFirst.mockResolvedValue(null);
    await expect(
      collect(service.ask('u1', 'nope', { question: 'q' })),
    ).rejects.toThrow('会话不存在');
  });
});
