/**
 * 知识库成员共享集成测试：
 * owner/editor/viewer 三级权限、邀请/改角色/移除/退出、共享检索可见性。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as conversationsRoute from '@/app/api/conversations/route';
import * as docDetailRoute from '@/app/api/kb/[id]/documents/[docId]/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as kbDetailRoute from '@/app/api/kb/[id]/route';
import * as kbRoute from '@/app/api/kb/route';
import * as memberRoute from '@/app/api/kb/[id]/members/[memberId]/route';
import * as membersRoute from '@/app/api/kb/[id]/members/route';
import { retrieve } from '@/lib/rag/retriever';
import { call, expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

interface KbWithRole {
  id: string;
  name: string;
  role: string;
}
interface MemberInfo {
  id: string;
  role: string;
  email: string;
}

const DOC = '# 共享资料\n\n共享知识库里的报销单须在每月 25 日前提交。';

/** owner 建库 + 一篇文档 + 邀请 target 为指定角色 */
async function seedSharedKb(targetEmail: string, role: 'viewer' | 'editor') {
  const owner = await registerUser(register, { email: 'owner@test.local' });
  const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
    body: { name: '共享库' },
  });

  const form = new FormData();
  form.append('file', new File([DOC], '共享资料.md', { type: 'text/markdown' }));
  const doc = await expectJson<{ id: string }>(
    documentsRoute.POST,
    'POST',
    `/api/kb/${kb.id}/documents`,
    201,
    { form },
    { id: kb.id },
  );
  await waitForDocSettled(doc.id);

  cookieJar.clear();
  const target = await registerUser(register, { email: targetEmail });

  // switch to owner session to invite
  cookieJar.clear();
  await loginAs('owner@test.local');

  await expectJson(
    membersRoute.POST,
    'POST',
    `/api/kb/${kb.id}/members`,
    201,
    { body: { email: targetEmail, role } },
    { id: kb.id },
  );

  // 切回 target 会话
  cookieJar.clear();
  cookieJar.clear();
  await loginAs(targetEmail);

  return { owner, target, kbId: kb.id, docId: doc.id };
}

async function loginAs(email: string): Promise<void> {
  await expectJson(
    (await import('@/app/api/auth/login/route')).POST,
    'POST',
    '/api/auth/login',
    200,
    { body: { email, password: 'password-123' } },
  );
}

beforeEach(async () => {
  await resetState();
});

describe('成员邀请与列表', () => {
  it('邀请成员后列表含所有者与成员', async () => {
    const { kbId, target } = await seedSharedKb('member@test.local', 'viewer');

    const list = await expectJson<{ owner: MemberInfo; members: MemberInfo[] }>(
      membersRoute.GET,
      'GET',
      `/api/kb/${kbId}/members`,
      200,
      {},
      { id: kbId },
    );
    expect(list.owner.role).toBe('owner');
    expect(list.owner.email).toBe('owner@test.local');
    expect(list.members).toHaveLength(1);
    expect(list.members[0]).toMatchObject({ email: target.email, role: 'viewer' });
  });

  it('未注册邮箱 / 重复邀请 / 邀请所有者均被拒绝', async () => {
    const { kbId } = await seedSharedKb('member@test.local', 'viewer');
    await loginAs('owner@test.local');

    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      404,
      { body: { email: 'ghost@test.local', role: 'viewer' } },
      { id: kbId },
    );
    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      409,
      { body: { email: 'member@test.local', role: 'editor' } },
      { id: kbId },
    );
    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      409,
      { body: { email: 'owner@test.local', role: 'viewer' } },
      { id: kbId },
    );
  });

  it('非所有者不能邀请成员', async () => {
    const { kbId } = await seedSharedKb('member@test.local', 'editor');

    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      403,
      { body: { email: 'other@test.local', role: 'viewer' } },
      { id: kbId },
    );
  });
});

describe('viewer 只读权限', () => {
  it('可看文档，但上传/删除/改库/删库一律 403', async () => {
    const { kbId, docId } = await seedSharedKb('reader@test.local', 'viewer');

    // 可读
    await expectJson(docDetailRoute.GET, 'GET', `/api/kb/${kbId}/documents/${docId}`, 200, {}, {
      id: kbId,
      docId,
    });

    // 不可写
    const form = new FormData();
    form.append('file', new File(['x'], 'x.md', { type: 'text/markdown' }));
    const upload = await call(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      { form },
      { id: kbId },
    );
    expect(upload.status).toBe(403);

    const del = await call(
      docDetailRoute.DELETE,
      'DELETE',
      `/api/kb/${kbId}/documents/${docId}`,
      {},
      { id: kbId, docId },
    );
    expect(del.status).toBe(403);

    const patch = await call(
      kbDetailRoute.PATCH,
      'PATCH',
      `/api/kb/${kbId}`,
      { body: { name: 'hacked' } },
      { id: kbId },
    );
    expect(patch.status).toBe(403);

    const delKb = await call(kbDetailRoute.DELETE, 'DELETE', `/api/kb/${kbId}`, {}, { id: kbId });
    expect(delKb.status).toBe(403);
  });

  it('成员不能邀请他人', async () => {
    const { kbId } = await seedSharedKb('reader@test.local', 'viewer');
    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      403,
      { body: { email: 'other@test.local', role: 'viewer' } },
      { id: kbId },
    );
  });
});

describe('editor 写权限', () => {
  it('可上传与删除文档，但不能改库/删库/管成员', async () => {
    const { kbId, docId } = await seedSharedKb('writer@test.local', 'editor');

    const form = new FormData();
    form.append('file', new File(['编辑上传的内容'], '新文档.md', { type: 'text/markdown' }));
    await expectJson(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      201,
      { form },
      { id: kbId },
    );

    await expectJson(
      docDetailRoute.DELETE,
      'DELETE',
      `/api/kb/${kbId}/documents/${docId}`,
      200,
      {},
      { id: kbId, docId },
    );

    const patch = await call(
      kbDetailRoute.PATCH,
      'PATCH',
      `/api/kb/${kbId}`,
      { body: { name: 'hacked' } },
      { id: kbId },
    );
    expect(patch.status).toBe(403);

    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      403,
      { body: { email: 'other@test.local', role: 'viewer' } },
      { id: kbId },
    );
  });
});

describe('角色变更与移除', () => {
  it('owner 降级 editor → viewer 后失去写权限', async () => {
    const { kbId, target } = await seedSharedKb('demoted@test.local', 'editor');

    // 切 owner 改角色
    cookieJar.clear();
    await loginAs('owner@test.local');
    const list = await expectJson<{ members: MemberInfo[] }>(
      membersRoute.GET,
      'GET',
      `/api/kb/${kbId}/members`,
      200,
      {},
      { id: kbId },
    );
    const memberId = list.members.find((m) => m.email === target.email)!.id;
    await expectJson(
      memberRoute.PATCH,
      'PATCH',
      `/api/kb/${kbId}/members/${memberId}`,
      200,
      { body: { role: 'viewer' } },
      { id: kbId, memberId },
    );

    // 切回 target：上传被拒
    cookieJar.clear();
    await loginAs('demoted@test.local');
    const form = new FormData();
    form.append('file', new File(['x'], 'x.md', { type: 'text/markdown' }));
    const upload = await call(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kbId}/documents`,
      { form },
      { id: kbId },
    );
    expect(upload.status).toBe(403);
  });

  it('移除成员后访问回到 404；成员可自行退出', async () => {
    const { kbId, target } = await seedSharedKb('leaver@test.local', 'viewer');

    // owner 移除
    cookieJar.clear();
    await loginAs('owner@test.local');
    const list = await expectJson<{ members: MemberInfo[] }>(
      membersRoute.GET,
      'GET',
      `/api/kb/${kbId}/members`,
      200,
      {},
      { id: kbId },
    );
    const memberId = list.members.find((m) => m.email === target.email)!.id;
    await expectJson(
      memberRoute.DELETE,
      'DELETE',
      `/api/kb/${kbId}/members/${memberId}`,
      200,
      {},
      { id: kbId, memberId },
    );

    // target 访问 404
    cookieJar.clear();
    await loginAs('leaver@test.local');
    await expectJson(kbDetailRoute.GET, 'GET', `/api/kb/${kbId}`, 404, {}, { id: kbId });

    // 自行退出：再邀请后走 DELETE
    cookieJar.clear();
    await loginAs('owner@test.local');
    const added = await expectJson<MemberInfo>(
      membersRoute.POST,
      'POST',
      `/api/kb/${kbId}/members`,
      201,
      { body: { email: 'leaver@test.local', role: 'viewer' } },
      { id: kbId },
    );
    cookieJar.clear();
    await loginAs('leaver@test.local');
    await expectJson(
      memberRoute.DELETE,
      'DELETE',
      `/api/kb/${kbId}/members/${added.id}`,
      200,
      {},
      { id: kbId, memberId: added.id },
    );
    await expectJson(kbDetailRoute.GET, 'GET', `/api/kb/${kbId}`, 404, {}, { id: kbId });
  });
});

describe('共享的知识库列表与检索', () => {
  it('成员的 kb 列表能看到共享库（带角色），检索能命中共享文档', async () => {
    const { kbId, target } = await seedSharedKb('teammate@test.local', 'viewer');

    const list = await expectJson<KbWithRole[]>(kbRoute.GET, 'GET', '/api/kb', 200);
    const shared = list.find((k) => k.id === kbId);
    expect(shared).toBeTruthy();
    expect(shared!.role).toBe('viewer');

    const chunks = await retrieve(target.id, '报销单 25 日 提交', { knowledgeBaseId: kbId });
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].filename).toBe('共享资料.md');
  });

  it('共享成员可在绑定知识库的会话中问答', async () => {
    const { kbId } = await seedSharedKb('asker@test.local', 'viewer');

    const conv = await expectJson<{ id: string }>(
      conversationsRoute.POST,
      'POST',
      '/api/conversations',
      201,
      { body: { knowledgeBaseId: kbId } },
    );
    expect(conv.id).toBeTruthy();
  });
});
