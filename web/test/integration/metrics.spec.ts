/**
 * 可观测性集成测试：跑过真实请求后，/api/health/metrics 能看到对应指标。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as chatRoute from '@/app/api/chat/route';
import * as conversationsRoute from '@/app/api/conversations/route';
import * as metricsRoute from '@/app/api/health/metrics/route';
import * as kbRoute from '@/app/api/kb/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import { call, expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

beforeEach(async () => {
  await resetState();
});

describe('指标暴露', () => {
  it('请求量 / 检索 / 入库 / 问答引擎指标随真实请求增长', async () => {
    await registerUser(register);
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '指标库' },
    });

    const form = new FormData();
    form.append('file', new File(['报销单须在每月 25 日前提交。'], '报销制度.md', { type: 'text/markdown' }));
    const doc = await expectJson<{ id: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form },
      { id: kb.id },
    );
    await waitForDocSettled(doc.id);

    const conv = await expectJson<{ id: string }>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: { knowledgeBaseId: kb.id } },
    );
    await (
      await call(chatRoute.POST, 'POST', '/api/chat', {
        body: {
          conversationId: conv.id,
          mode: 'rag',
          messages: [{ role: 'user', parts: [{ type: 'text', text: '报销单什么时候提交' }] }],
        },
      })
    ).text();

    const res = await call(metricsRoute.GET, 'GET', '/api/health/metrics');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('text/plain');
    const metrics = await res.text();

    // HTTP 请求指标（route label 有界）
    expect(metrics).toContain('http_requests_total{route="POST /api/kb",status="201"}');
    expect(metrics).toContain('http_request_duration_ms_bucket{route="POST /api/kb",le="+Inf"}');

    // 入库与检索
    expect(metrics).toContain('ingest_total{status="READY"} 1');
    expect(metrics).toContain('retrieval_duration_ms_count');
    expect(metrics).toContain('retrieval_queries_total{hit="true"} 1');

    // 问答引擎分布与流式耗时
    expect(metrics).toContain('chat_streams_total{engine="rag"} 1');
    expect(metrics).toContain('chat_stream_duration_ms_count{engine="rag"} 1');
  });
});
