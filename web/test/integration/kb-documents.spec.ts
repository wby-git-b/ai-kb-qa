/**
 * 知识库 / 文档入库集成测试：
 * CRUD 与越权隔离 + 上传解析分块（偏移量还原原文）+ SSRF/类型/大小防线。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as docDetailRoute from '@/app/api/kb/[id]/documents/[docId]/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as kbDetailRoute from '@/app/api/kb/[id]/route';
import * as kbRoute from '@/app/api/kb/route';
import { call, expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const registerHandler = registerRoute.POST;

interface Kb {
  id: string;
  name: string;
}
interface Chunk {
  id: string;
  chunkIndex: number;
  content: string;
  startOffset: number | null;
  endOffset: number | null;
}
interface Doc {
  id: string;
  filename: string;
  status: string;
  chunkCount: number;
  content: string | null;
  errorMessage: string | null;
  chunks?: Chunk[];
}

const SAMPLE_MD = `# 报销制度

报销单须在每月 25 日前提交，逾期顺延至下月处理。
审批流程为 3 个工作日内完成，金额超过 5000 元需部门总监审批。
差旅住宿标准为每人每天 200 元，伙食补助每人每天 80 元。
打车费需附行程单，发票抬头必须为公司全称。`;

function uploadForm(filename: string, content: string | Uint8Array, type = 'text/markdown'): FormData {
  const form = new FormData();
  const blobPart = typeof content === 'string' ? content : new Uint8Array(content);
  form.append('file', new File([blobPart], filename, { type }));
  return form;
}

async function createKb(name = '测试知识库'): Promise<Kb> {
  return expectJson(kbRoute.POST, 'POST', '/api/kb', 201, { body: { name } });
}

beforeEach(async () => {
  await resetState();
  // 每个用例自带一个已登录用户（越权用例内部会另注册他人）
  await registerUser(registerHandler);
});

describe('知识库 CRUD 与越权隔离', () => {
  it('创建 → 列表 → 重命名 → 删除', async () => {
    const kb = await createKb('产品手册');

    const list = await expectJson<Kb[]>(kbRoute.GET, 'GET', '/api/kb', 200);
    expect(list).toHaveLength(1);
    expect(list[0].name).toBe('产品手册');

    const updated = await expectJson<Kb>(
      kbDetailRoute.PATCH,
      'PATCH',
      `/api/kb/${kb.id}`,
      200,
      { body: { name: '产品手册 v2' } },
      { id: kb.id },
    );
    expect(updated.name).toBe('产品手册 v2');

    await expectJson(kbDetailRoute.DELETE, 'DELETE', `/api/kb/${kb.id}`, 200, {}, { id: kb.id });
    expect(await expectJson<Kb[]>(kbRoute.GET, 'GET', '/api/kb', 200)).toHaveLength(0);
  });

  it('他人知识库不可见（越权统一 404，不泄露存在性）', async () => {
    const owner = await registerUser(registerHandler, { email: 'owner@test.local' });
    const kb = await createKb('私有库');
    expect(owner.id).toBeTruthy();

    cookieJar.clear();
    await registerUser(registerHandler, { email: 'intruder@test.local' });

    const detail = await call(kbDetailRoute.GET, 'GET', `/api/kb/${kb.id}`, {}, { id: kb.id });
    expect(detail.status).toBe(404);

    const patch = await call(kbDetailRoute.PATCH, 'PATCH', `/api/kb/${kb.id}`, {
      body: { name: 'hacked' },
    }, { id: kb.id });
    expect(patch.status).toBe(404);

    const del = await call(kbDetailRoute.DELETE, 'DELETE', `/api/kb/${kb.id}`, {}, { id: kb.id });
    expect(del.status).toBe(404);
  });
});

describe('文档上传入库', () => {
  it('上传 md：解析 → 分块（偏移量可还原原文）→ 状态 READY', async () => {
    const kb = await createKb();

    const uploaded = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form: uploadForm('报销制度.md', SAMPLE_MD) },
      { id: kb.id },
    );
    // 入库转后台：上传接口立即回 PROCESSING，轮询到终态再断言
    const doc = (await waitForDocSettled(uploaded.id)) as unknown as Doc;

    expect(doc.status).toBe('READY');
    expect(doc.filename).toBe('报销制度.md');
    expect(doc.chunkCount).toBeGreaterThan(0);

    const detail = await expectJson<Doc>(
      docDetailRoute.GET,
      'GET',
      `/api/kb/${kb.id}/documents/${doc.id}`,
      200,
      {},
      { id: kb.id, docId: doc.id },
    );
    expect(detail.chunks?.length).toBe(doc.chunkCount);

    // 引用溯源的基础性质：每个分块都能按偏移量切回原文
    const text = detail.content ?? '';
    for (const chunk of detail.chunks ?? []) {
      expect(chunk.startOffset).not.toBeNull();
      expect(text.slice(chunk.startOffset!, chunk.endOffset!)).toBe(chunk.content);
    }
  });

  it('上传 txt 后文档详情返回按 chunkIndex 排序的分块', async () => {
    const kb = await createKb();
    const uploaded = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form: uploadForm('note.txt', 'x'.repeat(2500), 'text/plain') },
      { id: kb.id },
    );
    const doc = (await waitForDocSettled(uploaded.id)) as unknown as Doc;
    expect(doc.status).toBe('READY');
    expect(doc.chunkCount).toBe(3); // 1000/200 滑窗

    const detail = await expectJson<Doc>(
      docDetailRoute.GET,
      'GET',
      `/api/kb/${kb.id}/documents/${doc.id}`,
      200,
      {},
      { id: kb.id, docId: doc.id },
    );
    const indexes = (detail.chunks ?? []).map((c) => c.chunkIndex);
    expect(indexes).toEqual([...indexes].sort((a, b) => a - b));
  });

  it('不支持的扩展名返回 400 unsupported_file_type', async () => {
    const kb = await createKb();
    const body = await expectJson<{ code: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      400,
      { form: uploadForm('evil.exe', 'binary', 'application/octet-stream') },
      { id: kb.id },
    );
    expect(body.code).toBe('unsupported_file_type');
  });

  it('空文件返回 400', async () => {
    const kb = await createKb();
    await expectJson(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      400,
      { form: uploadForm('empty.txt', '', 'text/plain') },
      { id: kb.id },
    );
  });

  it('超过大小上限返回 400 file_too_large', async () => {
    const kb = await createKb();
    // MAX_UPLOAD_BYTES 默认 2MB，构造 2MB+1 字节
    const body = await expectJson<{ code: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      400,
      { form: uploadForm('huge.txt', 'a'.repeat(2 * 1024 * 1024 + 1), 'text/plain') },
      { id: kb.id },
    );
    expect(body.code).toBe('file_too_large');
  });

  it('网页抓取命中 SSRF 防线返回 400 unsafe_url', async () => {
    const kb = await createKb();
    const form = new FormData();
    form.append('url', 'http://127.0.0.1:8080/internal');

    const body = await expectJson<{ code: string }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      400,
      { form },
      { id: kb.id },
    );
    expect(body.code).toBe('unsafe_url');
  });

  it('删除文档后不可再查', async () => {
    const kb = await createKb();
    const doc = await expectJson<Doc>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form: uploadForm('del.md', SAMPLE_MD) },
      { id: kb.id },
    );

    await expectJson(
      docDetailRoute.DELETE,
      'DELETE',
      `/api/kb/${kb.id}/documents/${doc.id}`,
      200,
      {},
      { id: kb.id, docId: doc.id },
    );

    const gone = await call(
      docDetailRoute.GET,
      'GET',
      `/api/kb/${kb.id}/documents/${doc.id}`,
      {},
      { id: kb.id, docId: doc.id },
    );
    expect(gone.status).toBe(404);
  });
});
