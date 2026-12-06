/**
 * RAG 问答链路集成测试：
 * pgvector 检索（真实向量列 + mock embedding）→ 流式回答 → 引用落库。
 * 同时覆盖会话归属隔离与参数校验。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as chatRoute from '@/app/api/chat/route';
import * as conversationDetailRoute from '@/app/api/conversations/[id]/route';
import * as conversationsRoute from '@/app/api/conversations/route';
import * as kbRoute from '@/app/api/kb/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import { prisma } from '@/lib/db';
import { retrieve } from '@/lib/rag/retriever';
import { call, expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;
const chat = chatRoute.POST;

const REIMBURSE_MD = `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
金额超过 5000 元需部门总监审批。`;

const EQUIPMENT_MD = `# 设备领用

电脑由设备组在入职当日发放，显示器按需申领。
设备损坏需在 3 日内报备，遗失照价赔偿。`;

interface Conversation {
  id: string;
  title: string;
  knowledgeBaseId: string | null;
}

async function seedKbWithDocs(): Promise<{ kbId: string; convId: string }> {
  const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
    body: { name: '制度库' },
  });

  for (const [filename, content] of [
    ['报销制度.md', REIMBURSE_MD],
    ['设备领用.md', EQUIPMENT_MD],
  ] as const) {
    const form = new FormData();
    form.append('file', new File([content], filename, { type: 'text/markdown' }));
    const doc = await expectJson<{ id: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form },
      { id: kb.id },
    );
    // 后台入库完成后再进问答用例，否则检索抢跑会假红
    await waitForDocSettled(doc.id);
  }

  const conv = await expectJson<Conversation>(
    conversationsRoute.POST,
    'POST',
    '/api/conversations',
    201,
    { body: { knowledgeBaseId: kb.id } },
  );
  return { kbId: kb.id, convId: conv.id };
}

function askBody(conversationId: string, text: string, mode?: 'rag' | 'agentic' | 'pi') {
  return {
    conversationId,
    messages: [{ role: 'user', parts: [{ type: 'text', text }] }],
    ...(mode ? { mode } : {}),
  };
}

beforeEach(async () => {
  await resetState();
});

describe('pgvector 检索（retrieve）', () => {
  it('命中主题正确的文档，且分块带偏移量', async () => {
    const user = await registerUser(register);
    const { kbId } = await seedKbWithDocs();

    const chunks = await retrieve(user.id, '报销单最晚什么时候提交', {
      knowledgeBaseId: kbId,
      topK: 2,
    });

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].filename).toBe('报销制度.md');
    expect(chunks[0].content).toContain('报销单');
    expect(chunks[0].startOffset).not.toBeNull();
    expect(chunks[0].endOffset).not.toBeNull();
  });

  it('filename 过滤生效', async () => {
    const user = await registerUser(register);
    const { kbId } = await seedKbWithDocs();

    const chunks = await retrieve(user.id, '领用 电脑 设备', {
      knowledgeBaseId: kbId,
      filename: '设备',
    });

    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((c) => c.filename.includes('设备'))).toBe(true);
  });

  it('跨用户检索被隔离（查不到他人知识库）', async () => {
    await registerUser(register);
    const { kbId } = await seedKbWithDocs();

    cookieJar.clear();
    const intruder = await registerUser(register, { email: 'intruder@test.local' });
    const chunks = await retrieve(intruder.id, '报销单提交 25 日', { knowledgeBaseId: kbId });

    expect(chunks).toHaveLength(0);
  });
});

describe('SSE 流式问答（mock LLM，经典 RAG 引擎）', () => {
  it('流式响应含资料 part 与 mock 回答，消息与引用落库', async () => {
    await registerUser(register);
    const { kbId, convId } = await seedKbWithDocs();

    const res = await call(chat, 'POST', '/api/chat', {
      body: askBody(convId, '报销单最晚什么时候提交？', 'rag'),
    });
    expect(res.status).toBe(200);
    const streamText = await res.text();

    // UIMessage 流里带 data-sources part（引用数据）与文本增量
    expect(streamText).toContain('data-sources');
    expect(streamText).toContain('报销制度.md');
    expect(streamText).toContain('text-delta');
    // 引擎标注：流里有 data-engine，落库的是实际引擎
    expect(streamText).toContain('data-engine');

    // 落库：一问一答，助手消息带引用来源
    const messages = await prisma.message.findMany({
      where: { conversationId: convId },
      orderBy: { createdAt: 'asc' },
    });
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('user');
    expect(messages[0].content).toBe('报销单最晚什么时候提交？');
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].content.length).toBeGreaterThan(0);
    expect(messages[1].engine).toBe('rag');
    const sources = messages[1].sources as unknown as Array<{ filename: string }>;
    expect(sources.length).toBeGreaterThan(0);
    expect(sources[0].filename).toBe('报销制度.md');

    // 会话标题被首个问题自动命名
    const conv = await prisma.conversation.findUnique({ where: { id: convId } });
    expect(conv?.title).toBe('报销单最晚什么时候提交？'.slice(0, 30));
  });

  it('知识库为空时直接给上传引导（不编造、不白跑模型）', async () => {
    await registerUser(register);
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '空库' },
    });
    const conv = await expectJson<Conversation>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: { knowledgeBaseId: kb.id } },
    );

    const res = await call(chat, 'POST', '/api/chat', {
      body: askBody(conv.id, '报销单最晚什么时候提交？', 'rag'),
    });
    const streamText = await res.text();
    // 空库预检拦截：回上传引导而非空洞的"没找到"，且不发起模型调用
    expect(streamText).toContain('还没有可检索的文档');

    const messages = await prisma.message.findMany({
      where: { conversationId: conv.id },
      orderBy: { createdAt: 'asc' },
    });
    // 提问与引导回答都落库，刷新后对话不缺角
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe('user');
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].sources).toEqual([]);
  });

  it('未指定 mode 且无真实 Key 时走经典 RAG（可离线复现）', async () => {
    await registerUser(register);
    const { convId } = await seedKbWithDocs();

    const res = await call(chat, 'POST', '/api/chat', {
      body: askBody(convId, '设备损坏怎么办'),
    });
    expect(res.status).toBe(200);
    const streamText = await res.text();
    expect(streamText).toContain('data-sources');
  });

  it('多轮对话带历史（第二轮可见上一轮问答）', async () => {
    await registerUser(register);
    const { convId } = await seedKbWithDocs();

    await (await call(chat, 'POST', '/api/chat', {
      body: askBody(convId, '报销单最晚什么时候提交？', 'rag'),
    })).text();
    await (await call(chat, 'POST', '/api/chat', {
      body: askBody(convId, '那审批要多久？', 'rag'),
    })).text();

    const detail = await expectJson<{ messages: Array<{ role: string; content: string }> }>(
      conversationDetailRoute.GET,
      'GET',
      `/api/conversations/${convId}`,
      200,
      {},
      { id: convId },
    );
    expect(detail.messages).toHaveLength(4);
  });
});

describe('会话接口与归属隔离', () => {
  it('他人会话不可访问（404），提问也被拒绝', async () => {
    await registerUser(register, { email: 'owner@test.local' });
    const { convId } = await seedKbWithDocs();

    cookieJar.clear();
    await registerUser(register, { email: 'thief@test.local' });

    const detail = await call(
      conversationDetailRoute.GET,
      'GET',
      `/api/conversations/${convId}`,
      {},
      { id: convId },
    );
    expect(detail.status).toBe(404);

    const ask = await call(chat, 'POST', '/api/chat', {
      body: askBody(convId, '报销单什么时候提交', 'rag'),
    });
    expect(ask.status).toBe(404);
  });

  it('参数校验：缺 conversationId / 非法 mode 返回 400', async () => {
    await registerUser(register);
    const { convId } = await seedKbWithDocs();

    const missing = await call(chat, 'POST', '/api/chat', {
      body: { messages: [{ role: 'user', parts: [{ type: 'text', text: 'hi' }] }] },
    });
    expect(missing.status).toBe(400);

    const badMode = await call(chat, 'POST', '/api/chat', {
      body: { ...askBody(convId, 'hi'), mode: 'bogus' },
    });
    expect(badMode.status).toBe(400);
  });

  it('会话列表按用户返回', async () => {
    await registerUser(register, { email: 'only@test.local' });
    const { convId } = await seedKbWithDocs();

    const list = await expectJson<Conversation[]>(
      conversationsRoute.GET,
      'GET',
      '/api/conversations',
      200,
    );
    expect(list.map((c) => c.id)).toContain(convId);
  });
});
