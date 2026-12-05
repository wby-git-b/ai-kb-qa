/**
 * 文档生命周期集成测试：
 * 同名替换（增量更新）、失败重试（凭落库原文重跑入库）、幂等与权限。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as loginRoute from '@/app/api/auth/login/route';
import * as registerRoute from '@/app/api/auth/register/route';
import * as retryRoute from '@/app/api/kb/[id]/documents/[docId]/retry/route';
import * as docDetailRoute from '@/app/api/kb/[id]/documents/[docId]/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as kbRoute from '@/app/api/kb/route';
import * as membersRoute from '@/app/api/kb/[id]/members/route';
import { prisma } from '@/lib/db';
import { retrieve } from '@/lib/rag/retriever';
import { call, expectJson, registerUser, resetState, waitForDocSettled, type TestUser } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

interface Doc {
  id: string;
  filename: string;
  status: string;
  chunkCount: number;
  /** 全文只在详情接口返回；列表接口仅元数据 */
  content?: string | null;
  errorMessage: string | null;
}

let owner: TestUser;

function uploadForm(filename: string, content: string): FormData {
  const form = new FormData();
  form.append('file', new File([content], filename, { type: 'text/markdown' }));
  return form;
}

async function loginAs(email: string): Promise<void> {
  await expectJson(loginRoute.POST, 'POST', '/api/auth/login', 200, {
    body: { email, password: 'password-123' },
  });
}

async function createKb(name = '文档生命周期'): Promise<string> {
  const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
    body: { name },
  });
  return kb.id;
}

beforeEach(async () => {
  await resetState();
  owner = await registerUser(register, { email: 'owner@test.local' });
});

describe('同名替换（增量更新）', () => {
  it('同库同名文件重传后旧版被替换，检索命中新内容', async () => {
    const kbId = await createKb();

    const oldDoc = await expectJson<{ id: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('制度.md', '# 制度\n\n旧版规定：报销单在每月 10 日前提交。') },
      { id: kbId },
    );
    await waitForDocSettled(oldDoc.id);
    const newDoc = await expectJson<{ id: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('制度.md', '# 制度\n\n新版规定：报销单在每月 25 日前提交。') },
      { id: kbId },
    );
    await waitForDocSettled(newDoc.id);

    const docs = await expectJson<Doc[]>(
      documentsRoute.GET,
      'GET',
      `/api/kb/${kbId}/documents`,
      200,
      {},
      { id: kbId },
    );
    expect(docs).toHaveLength(1);
    // 列表只回元数据（不带全文）；替换后只剩新版一篇
    expect(docs[0].content).toBeUndefined();
    expect(docs[0].filename).toBe('制度.md');
    const detail = await expectJson<Doc>(
      docDetailRoute.GET,
      'GET',
      `/api/kb/${kbId}/documents/${docs[0].id}`,
      200,
      {},
      { id: kbId, docId: docs[0].id },
    );
    expect(detail.content).toContain('25 日');

    // 检索应命中新版内容，旧版分块已被清掉
    const chunks = await retrieve(owner.id, '报销单 提交 25 日', { knowledgeBaseId: kbId });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].content).toContain('25 日');
  });
});

describe('失败重试', () => {
  it('FAILED 文档凭落库原文重跑入库回到 READY', async () => {
    const kbId = await createKb();
    const uploaded = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('重试.md', '# 重试资料\n\n重试后的内容应当可以被检索到。') },
      { id: kbId },
    );
    const doc = (await waitForDocSettled(uploaded.id)) as unknown as Doc;
    expect(doc.status).toBe('READY');

    // 模拟入库失败（分块被清、状态 FAILED，但原文仍在）
    await prisma.chunk.deleteMany({ where: { documentId: doc.id } });
    await prisma.document.update({
      where: { id: doc.id },
      data: { status: 'FAILED', errorMessage: '模拟失败', chunkCount: 0 },
    });

    await expectJson(
      retryRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents/${doc.id}/retry`,
      200,
      {},
      { id: kbId, docId: doc.id },
    );
    const retried = (await waitForDocSettled(doc.id)) as unknown as Doc;
    expect(retried.status).toBe('READY');
    expect(retried.chunkCount).toBeGreaterThan(0);
    expect(retried.errorMessage).toBeNull();

    const chunks = await retrieve(owner.id, '重试 检索', { knowledgeBaseId: kbId });
    expect(chunks.length).toBeGreaterThan(0);
  });

  it('READY 文档重试是无操作幂等', async () => {
    const kbId = await createKb();
    const uploaded = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('幂等.md', '# 幂等\n\n内容。') },
      { id: kbId },
    );
    const doc = (await waitForDocSettled(uploaded.id)) as unknown as Doc;
    expect(doc.status).toBe('READY');

    const again = await expectJson<Doc>(
      retryRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents/${doc.id}/retry`,
      200,
      {},
      { id: kbId, docId: doc.id },
    );
    expect(again.status).toBe('READY');
    expect(again.id).toBe(doc.id);
  });

  it('原文缺失的 FAILED 文档重试返回 400 content_missing', async () => {
    const kbId = await createKb();
    const doc = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('缺原文.md', '# 无原文\n\n内容。') },
      { id: kbId },
    );
    // 等后台入库结束再改状态，避免 ingest 把 FAILED 竞态改回 READY
    await waitForDocSettled(doc.id);
    await prisma.document.update({
      where: { id: doc.id },
      data: { status: 'FAILED', content: null },
    });

    const body = await expectJson<{ code: string }>(
      retryRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents/${doc.id}/retry`,
      400,
      {},
      { id: kbId, docId: doc.id },
    );
    expect(body.code).toBe('content_missing');
  });

  it('只读成员不能重试（非成员 404 / viewer 403）', async () => {
    const kbId = await createKb();
    const doc = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form: uploadForm('a.md', '# a\n\n内容。') },
      { id: kbId },
    );
    await waitForDocSettled(doc.id);
    await prisma.document.update({ where: { id: doc.id }, data: { status: 'FAILED' } });

    cookieJar.clear();
    await registerUser(register, { email: 'reader@test.local' });
    const asStranger = await call(
      retryRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents/${doc.id}/retry`,
      {},
      { id: kbId, docId: doc.id },
    );
    expect(asStranger.status).toBe(404); // 非成员：不泄露存在性

    cookieJar.clear();
    await loginAs('owner@test.local');
    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      201,
      { body: { email: 'reader@test.local', role: 'viewer' } },
      { id: kbId },
    );

    cookieJar.clear();
    await loginAs('reader@test.local');
    const asViewer = await call(
      retryRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents/${doc.id}/retry`,
      {},
      { id: kbId, docId: doc.id },
    );
    expect(asViewer.status).toBe(403);
  });
});
