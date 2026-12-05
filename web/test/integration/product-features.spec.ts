/**
 * 产品闭环接口集成测试：
 * 检索测试台 / 会话改名与翻页 / 账号设置 / 用量统计。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as loginRoute from '@/app/api/auth/login/route';
import * as meRoute from '@/app/api/auth/me/route';
import * as conversationDetailRoute from '@/app/api/conversations/[id]/route';
import * as conversationsRoute from '@/app/api/conversations/route';
import * as kbRoute from '@/app/api/kb/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as retrieveRoute from '@/app/api/kb/[id]/retrieve/route';
import * as statsRoute from '@/app/api/stats/route';
import { call, expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

const POLICY_MD = `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
审批流程为 3 个工作日内完成，金额超过 5000 元需部门总监审批。`;

const EQUIPMENT_MD = `# 设备领用

电脑由设备组在入职当日发放，显示器按需申领。
设备损坏需在 3 日内报备，遗失照价赔偿。`;

interface RetrieveResult {
  chunks: Array<{ chunkId: string; filename: string; score: number; content: string }>;
  tookMs: number;
  params: { topK: number; minScore: number };
}

async function seedKbWithDocs(): Promise<string> {
  const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
    body: { name: '制度库' },
  });
  for (const [filename, content] of [
    ['报销制度.md', POLICY_MD],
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
    await waitForDocSettled(doc.id);
  }
  return kb.id;
}

beforeEach(async () => {
  await resetState();
  await registerUser(register);
});

describe('检索测试台', () => {
  it('返回带分数的候选分块，支持 topK / 文件名过滤', async () => {
    const kbId = await seedKbWithDocs();

    const result = await expectJson<RetrieveResult>(
      retrieveRoute.POST,
      'POST',
      `/api/kb/${kbId}/retrieve`,
      200,
      { body: { query: '报销单什么时候提交', topK: 5, minScore: 0 } },
      { id: kbId },
    );
    expect(result.chunks.length).toBeGreaterThan(0);
    expect(result.params.topK).toBe(5);
    expect(result.chunks[0].score).toBeGreaterThan(0);
    expect(result.chunks[0].filename).toBe('报销制度.md');

    const filtered = await expectJson<RetrieveResult>(
      retrieveRoute.POST,
      'POST',
      `/api/kb/${kbId}/retrieve`,
      200,
      { body: { query: '报销', filename: '设备', minScore: 0 } },
      { id: kbId },
    );
    expect(filtered.chunks.every((c) => c.filename.includes('设备'))).toBe(true);
  });

  it('阈值过滤生效：minScore=1 只留满分候选', async () => {
    const kbId = await seedKbWithDocs();
    const result = await expectJson<RetrieveResult>(
      retrieveRoute.POST,
      'POST',
      `/api/kb/${kbId}/retrieve`,
      200,
      { body: { query: '完全不相关的火星移民问题', minScore: 1 } },
      { id: kbId },
    );
    expect(result.chunks.every((c) => c.score >= 1)).toBe(true);
  });

  it('非成员检索他人知识库 → 404（不泄露存在性）', async () => {
    const kbId = await seedKbWithDocs();
    cookieJar.clear();
    await registerUser(register, { email: 'intruder@test.local' });

    const res = await call(
      retrieveRoute.POST as never,
      'POST',
      `/api/kb/${kbId}/retrieve`,
      { body: { query: '报销' } },
      { id: kbId },
    );
    expect(res.status).toBe(404);
  });

  it('校验空查询与非法参数', async () => {
    const kbId = await seedKbWithDocs();
    const empty = await call(
      retrieveRoute.POST as never,
      'POST',
      `/api/kb/${kbId}/retrieve`,
      { body: { query: '' } },
      { id: kbId },
    );
    expect(empty.status).toBe(400);
  });
});

describe('会话管理', () => {
  it('重命名会话', async () => {
    const conv = await expectJson<{ id: string; title: string }>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: {} },
    );
    const updated = await expectJson<{ title: string }>(
      conversationDetailRoute.PATCH,
      'PATCH',
      `/api/conversations/${conv.id}`,
      200,
      { body: { title: '月度报销答疑' } },
      { id: conv.id },
    );
    expect(updated.title).toBe('月度报销答疑');
  });

  it('重命名他人会话 → 404', async () => {
    const conv = await expectJson<{ id: string }>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: {} },
    );
    cookieJar.clear();
    await registerUser(register, { email: 'intruder@test.local' });

    const res = await call(
      conversationDetailRoute.PATCH as never,
      'PATCH',
      `/api/conversations/${conv.id}`,
      { body: { title: 'hacked' } },
      { id: conv.id },
    );
    expect(res.status).toBe(404);
  });

  it('before 游标向前翻页（加载更早消息）', async () => {
    const conv = await expectJson<{ id: string }>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: {} },
    );
    // 直接落 120 条消息，验证 limit=50 默认窗口 + before 翻页
    const { prisma } = await import('@/lib/db');
    for (let i = 0; i < 120; i++) {
      await prisma.message.create({
        data: {
          conversationId: conv.id,
          role: i % 2 === 0 ? 'user' : 'assistant',
          content: `消息 ${i}`,
        },
      });
    }

    const first = await expectJson<{
      messages: Array<{ id: string; content: string }>;
      hasMore: boolean;
    }>(
      conversationDetailRoute.GET,
      'GET',
      `/api/conversations/${conv.id}`,
      200,
      {},
      { id: conv.id },
    );
    expect(first.messages).toHaveLength(50);
    expect(first.hasMore).toBe(true);
    expect(first.messages[49].content).toBe('消息 119');

    const older = await expectJson<{
      messages: Array<{ content: string }>;
      hasMore: boolean;
    }>(
      conversationDetailRoute.GET,
      'GET',
      `/api/conversations/${conv.id}?limit=50&before=${first.messages[0].id}`,
      200,
      {},
      { id: conv.id },
    );
    expect(older.messages).toHaveLength(50);
    expect(older.messages[49].content).toBe('消息 69');
  });
});

describe('账号设置', () => {
  it('更新昵称', async () => {
    const me = await expectJson<{ name: string | null }>(
      meRoute.PATCH,
      'PATCH',
      '/api/auth/me',
      200,
      { body: { name: '新昵称' } },
    );
    expect(me.name).toBe('新昵称');
  });

  it('修改密码：当前密码错误 → 400；正确则新密码可登录', async () => {
    const user = await registerUser(register, { email: 'pwd@test.local', password: 'old-pass-123' });

    const bad = await call(meRoute.PATCH as never, 'PATCH', '/api/auth/me', {
      body: { currentPassword: 'wrong', newPassword: 'brand-new-1' },
    });
    expect(bad.status).toBe(400);

    const ok = await call(meRoute.PATCH as never, 'PATCH', '/api/auth/me', {
      body: { currentPassword: 'old-pass-123', newPassword: 'brand-new-1' },
    });
    expect(ok.status).toBe(200);
    expect(user.email).toBe('pwd@test.local');

    // 新密码登录成功
    await expectJson(loginRoute.POST, 'POST', '/api/auth/login', 200, {
      body: { email: 'pwd@test.local', password: 'brand-new-1' },
    });
  });

  it('空 body（无可更新字段）→ 400', async () => {
    const res = await call(meRoute.PATCH as never, 'PATCH', '/api/auth/me', { body: {} });
    expect(res.status).toBe(400);
  });
});

describe('用量统计', () => {
  it('返回数据概览与运行指标结构', async () => {
    await seedKbWithDocs();
    await expectJson(conversationsRoute.POST, 'POST', '/api/conversations', 201, { body: {} });

    const stats = await expectJson<{
      data: {
        knowledgeBases: { owned: number; shared: number };
        documents: { total: number; byStatus: Array<{ status: string; count: number }> };
        chunks: { total: number };
        conversations: { total: number; messages: number };
      };
      runtime: { counters: unknown[]; histograms: unknown[] };
    }>(statsRoute.GET, 'GET', '/api/stats', 200);

    expect(stats.data.knowledgeBases.owned).toBe(1);
    expect(stats.data.documents.total).toBe(2);
    expect(stats.data.documents.byStatus.find((s) => s.status === 'READY')?.count).toBe(2);
    expect(stats.data.chunks.total).toBeGreaterThan(0);
    expect(stats.data.conversations.total).toBe(1);
    expect(stats.runtime).toHaveProperty('counters');
    expect(stats.runtime).toHaveProperty('histograms');
  });
});
