import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { MockLLMProvider } from '../src/llm/providers/mock-llm.provider';
import { LLM_PROVIDER } from '../src/llm/llm.tokens';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

/**
 * SSE 问答端到端：注册拿真 token → POST ask → 断言事件帧
 * （meta → token* → done）顺序与内容。Prisma/Redis 全部内存 fake，
 * LLM 用 MockLLMProvider(0) 快速流式产出。
 */
describe('POST /api/conversations/:id/ask (e2e)', () => {
  let app: INestApplication;
  let accessToken: string;

  const fakePrisma = {
    user: {
      findUnique: async () => null,
      create: async (args: { data: { email: string; passwordHash: string; name?: string } }) => ({
        id: 'u1',
        email: args.data.email,
        passwordHash: args.data.passwordHash,
        name: args.data.name ?? null,
        createdAt: new Date(),
      }),
    },
    refreshToken: {
      findUnique: async () => null,
      create: async () => ({}),
      update: async () => ({}),
      updateMany: async () => ({ count: 0 }),
    },
    conversation: {
      findFirst: async () => ({
        id: 'conv1',
        userId: 'u1',
        knowledgeBaseId: null,
        title: '新会话',
      }),
      update: async () => ({}),
    },
    message: {
      findMany: async () => [],
      create: async (args: { data: Record<string, unknown> }) => ({
        id: 'msg-1',
        ...args.data,
        createdAt: new Date(),
      }),
    },
    // 检索 SQL：返回一条伪造的命中分块
    $queryRaw: async () => [
      {
        id: 'chunk1',
        content: '分块是把长文档切成小段，每块带向量。',
        chunkIndex: 0,
        documentId: 'doc1',
        filename: 'guide.md',
        score: 0.91,
      },
    ],
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue(fakePrisma)
      .overrideProvider(RedisService)
      .useValue({
        get: async () => null,
        set: async () => undefined,
        hit: async () => 1,
        ping: async () => true,
      })
      .overrideProvider(LLM_PROVIDER)
      .useValue(new MockLLMProvider(0))
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();

    // 真实注册流程拿 access token
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'a@b.com', password: '12345678', name: 'tester' })
      .expect(201);
    accessToken = res.body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('SSE 事件帧：meta → token* → done，顺序正确且含引用来源', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/conversations/conv1/ask')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ question: '什么是分块？' })
      .expect(200);

    expect(res.headers['content-type']).toContain('text/event-stream');

    const body: string = res.text;
    const eventNames = [...body.matchAll(/^event: (\w+)$/gm)].map((m) => m[1]);
    expect(eventNames[0]).toBe('meta');
    expect(eventNames[eventNames.length - 1]).toBe('done');
    expect(eventNames.filter((e) => e === 'token').length).toBeGreaterThan(1);
    expect(eventNames).not.toContain('error');

    const metaLine = body.split('\n').find((l) => l.startsWith('data: {"conversationId"'));
    expect(metaLine).toContain('guide.md');
    expect(metaLine).toContain('msg-1'); // userMessageId

    // done 事件带 messageId 与耗时
    const doneLine = body.split('\n').find((l) => l.includes('"elapsedMs"'));
    expect(doneLine).toContain('msg-1');

    // 每帧都是单行 JSON（SSE 规范）
    for (const line of body.split('\n')) {
      if (line.startsWith('data:')) {
        expect(() => JSON.parse(line.slice(5).trim())).not.toThrow();
      }
    }
  });

  it('无效 body → 400 JSON（非 SSE）', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/conversations/conv1/ask')
      .set('Authorization', `Bearer ${accessToken}`)
      .send({ question: '' });
    expect(res.status).toBe(400);
  });

  it('无 token → 401', async () => {
    await request(app.getHttpServer())
      .post('/api/conversations/conv1/ask')
      .send({ question: '你好' })
      .expect(401);
  });
});
