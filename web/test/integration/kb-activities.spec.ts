/**
 * 知识库动态（审计）集成测试：
 * 关键操作留痕内容、成员/邀请链路、可见性（全员可见/非成员 404）、游标翻页。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as activitiesRoute from '@/app/api/kb/[id]/activities/route';
import * as docDetailRoute from '@/app/api/kb/[id]/documents/[docId]/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as inviteTokenRoute from '@/app/api/invites/[token]/route';
import * as kbDetailRoute from '@/app/api/kb/[id]/route';
import * as kbRoute from '@/app/api/kb/route';
import * as memberRoute from '@/app/api/kb/[id]/members/[memberId]/route';
import * as membersRoute from '@/app/api/kb/[id]/members/route';
import { expectJson, registerUser, resetState } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

async function loginAs(email: string): Promise<void> {
  await expectJson(
    (await import('@/app/api/auth/login/route')).POST,
    'POST',
    '/api/auth/login',
    200,
    { body: { email, password: 'password-123' } },
  );
}

interface ActivityItem {
  id: string;
  kind: string;
  target: string | null;
  detail: string | null;
  createdAt: string;
  actor: { name: string | null; email: string } | null;
}

async function getActivities(kbId: string, query = '') {
  return expectJson<{ activities: ActivityItem[]; nextCursor: string | null }>(
    activitiesRoute.GET,
    'GET',
    `/api/kb/${kbId}/activities${query}`,
    200,
    {},
    { id: kbId },
  );
}

function uploadForm(filename: string) {
  const form = new FormData();
  form.append('file', new File(['# 资料\n\n报销单须在每月 25 日前提交。'], filename, { type: 'text/markdown' }));
  return form;
}

beforeEach(async () => {
  await resetState();
});

describe('动态留痕', () => {
  it('文档上传/替换/删除、建库/改名都留痕，内容带对象名', async () => {
    await registerUser(register, { email: 'owner@test.local' });
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '审计库' },
    });

    await expectJson(documentsRoute.POST, 'POST', `/api/kb/${kb.id}/documents`, 201, {
      form: uploadForm('制度.md'),
    }, { id: kb.id });
    const second = await expectJson<{ id: string; replacedCount: number }>(
      documentsRoute.POST,
      'POST',
      `/api/kb/${kb.id}/documents`,
      201,
      { form: uploadForm('制度.md') },
      { id: kb.id },
    );
    expect(second.replacedCount).toBe(1);

    await expectJson(docDetailRoute.DELETE, 'DELETE', `/api/kb/${kb.id}/documents/${second.id}`, 200, {}, {
      id: kb.id,
      docId: second.id,
    });
    await expectJson(kbDetailRoute.PATCH, 'PATCH', `/api/kb/${kb.id}`, 200, {
      body: { name: '审计库v2' },
    }, { id: kb.id });

    const { activities } = await getActivities(kb.id);
    // 最新在前：改名 → 删文档 → 替换 → 上传 → 建库
    expect(activities.map((a) => a.kind)).toEqual([
      'kb_renamed',
      'doc_deleted',
      'doc_replaced',
      'doc_uploaded',
      'kb_created',
    ]);
    expect(activities[0]).toMatchObject({
      target: '审计库v2',
      detail: '审计库 → 审计库v2',
    });
    expect(activities[2]).toMatchObject({ target: '制度.md' });
    expect(activities[4]).toMatchObject({ target: '审计库' });
    expect(activities.every((a) => a.actor?.email === 'owner@test.local')).toBe(true);
  });

  it('邀请/入伙/改角色/自退/移除全链路留痕', async () => {
    await registerUser(register, { email: 'owner@test.local' });
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '协作库' },
    });

    // 邀请未注册邮箱 → 受邀人注册并接受
    const inv = await expectJson<{ token: string }>(
      membersRoute.POST,
      'POST',
      `/api/kb/${kb.id}/members`,
      201,
      { body: { email: 'joiner@test.local', role: 'viewer' } },
      { id: kb.id },
    );
    cookieJar.clear();
    await registerUser(register, { email: 'joiner@test.local' });
    await expectJson(inviteTokenRoute.POST, 'POST', `/api/invites/${inv.token}`, 201, {}, {
      token: inv.token,
    });

    // owner 改角色 → 成员自退
    cookieJar.clear();
    await loginAs('owner@test.local');
    const members = await expectJson<{ members: Array<{ id: string; userId: string; email: string }> }>(
      membersRoute.GET,
      'GET',
      `/api/kb/${kb.id}/members`,
      200,
      {},
      { id: kb.id },
    );
    const joinerRow = members.members.find((m) => m.email === 'joiner@test.local');
    expect(joinerRow).toBeTruthy();
    await expectJson(
      memberRoute.PATCH,
      'PATCH',
      `/api/kb/${kb.id}/members/${joinerRow!.id}`,
      200,
      { body: { role: 'editor' } },
      { id: kb.id, memberId: joinerRow!.id },
    );

    cookieJar.clear();
    await loginAs('joiner@test.local');
    await expectJson(
      memberRoute.DELETE,
      'DELETE',
      `/api/kb/${kb.id}/members/${joinerRow!.id}`,
      200,
      {},
      { id: kb.id, memberId: joinerRow!.id },
    );

    // 自退后 ta 已非成员（404 是对的），切回 owner 查看全链路留痕
    cookieJar.clear();
    await loginAs('owner@test.local');
    const { activities } = await getActivities(kb.id);
    const kinds = activities.map((a) => a.kind);
    expect(kinds).toContain('member_invited');
    expect(kinds).toContain('member_joined');
    expect(kinds).toContain('member_role_changed');
    expect(kinds).toContain('member_left');
    const roleChange = activities.find((a) => a.kind === 'member_role_changed')!;
    expect(roleChange).toMatchObject({
      target: 'joiner@test.local',
      detail: '只读 → 可编辑',
    });
  });

  it('全员可见；非成员统一 404', async () => {
    await registerUser(register, { email: 'owner@test.local' });
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '可见库' },
    });

    cookieJar.clear();
    await registerUser(register, { email: 'viewer@test.local' });
    cookieJar.clear();
    await loginAs('owner@test.local');
    await expectJson(
      membersRoute.POST,
      'POST',
      `/api/kb/${kb.id}/members`,
      201,
      { body: { email: 'viewer@test.local', role: 'viewer' } },
      { id: kb.id },
    );

    // viewer 成员可看
    cookieJar.clear();
    await loginAs('viewer@test.local');
    await getActivities(kb.id);

    // 非成员 404（不泄露存在性）
    cookieJar.clear();
    await registerUser(register, { email: 'outsider@test.local' });
    await expectJson(activitiesRoute.GET, 'GET', `/api/kb/${kb.id}/activities`, 404, {}, { id: kb.id });
  });

  it('游标翻页：limit + before 取更早记录', async () => {
    await registerUser(register, { email: 'owner@test.local' });
    const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: '翻页库' },
    });
    for (const name of ['a.md', 'b.md', 'c.md', 'd.md']) {
      await expectJson(documentsRoute.POST, 'POST', `/api/kb/${kb.id}/documents`, 201, {
        form: uploadForm(name),
      }, { id: kb.id });
    }

    const first = await getActivities(kb.id, '?limit=2');
    expect(first.activities).toHaveLength(2);
    expect(first.nextCursor).toBeTruthy();
    expect(first.activities.map((a) => a.target)).toEqual(['d.md', 'c.md']);

    const second = await getActivities(kb.id, `?limit=2&before=${encodeURIComponent(first.nextCursor!)}`);
    expect(second.activities.map((a) => a.target)).toEqual(['b.md', 'a.md']);
    // 第二页的记录全部更早
    expect(new Date(second.activities[0].createdAt).getTime()).toBeLessThan(
      new Date(first.activities[1].createdAt).getTime(),
    );
  });
});
