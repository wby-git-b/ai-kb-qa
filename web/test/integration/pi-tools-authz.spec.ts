/**
 * pi 工具多租户边界回归：工具的文档查询与 retriever 同权（owner OR 成员）。
 * 场景：会话绑定 KB 后成员被移除——工具不得再读到该 KB 的文档（历史绑定 ≠ 现在有权）。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ToolResultBudget } from '@ai-kb/core';
import * as registerRoute from '@/app/api/auth/register/route';
import * as documentsRoute from '@/app/api/kb/[id]/documents/route';
import * as kbRoute from '@/app/api/kb/route';
import * as memberRoute from '@/app/api/kb/[id]/members/[memberId]/route';
import * as membersRoute from '@/app/api/kb/[id]/members/route';
import {
  createListDocumentsTool,
  createReadDocumentTool,
  type KbToolContext,
} from '@/lib/pi/extension';
import { expectJson, registerUser, resetState, waitForDocSettled } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;
const DOC = '# 报销制度\n\n报销单须在每月 25 日前提交。';

function toolCtx(userId: string, knowledgeBaseId?: string): KbToolContext {
  return { userId, knowledgeBaseId, pushSources: () => [] };
}

/** 直接调工具 execute（跳过 agent 运行时的 signal/onUpdate/ctx 三个参数） */
async function runTool(
  tool: unknown,
  params: Record<string, unknown>,
): Promise<{ content: Array<{ text: string }> }> {
  type Exec = (
    id: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
    onUpdate?: unknown,
    ctx?: unknown,
  ) => Promise<{ content: Array<{ text: string }> }>;
  return (tool as { execute: Exec }).execute('test-call', params);
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function parse(result: { content: Array<{ text: string }> }): any {
  return JSON.parse(result.content[0].text);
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

interface Seed {
  kbId: string;
  memberUserId: string;
  memberRowId: string;
}

/** owner 建库 + 文档，邀请 member@test.local 为 viewer */
async function seedSharedKb(): Promise<Seed> {
  await registerUser(register, { email: 'owner@test.local' });
  const kb = await expectJson<{ id: string }>(kbRoute.POST, 'POST', '/api/kb', 201, {
    body: { name: '边界库' },
  });
  const form = new FormData();
  form.append('file', new File([DOC], '报销制度.md', { type: 'text/markdown' }));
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
  const member = await registerUser(register, { email: 'member@test.local' });
  cookieJar.clear();
  await loginAs('owner@test.local');
  await expectJson(
    membersRoute.POST,
    'POST',
    `/api/kb/${kb.id}/members`,
    201,
    { body: { email: 'member@test.local', role: 'viewer' } },
    { id: kb.id },
  );
  const list = await expectJson<{ members: Array<{ id: string; email: string }> }>(
    membersRoute.GET,
    'GET',
    `/api/kb/${kb.id}/members`,
    200,
    {},
    { id: kb.id },
  );
  const row = list.members.find((m) => m.email === 'member@test.local');
  if (!row) throw new Error('成员未创建');
  return { kbId: kb.id, memberUserId: member.id, memberRowId: row.id };
}

beforeEach(async () => {
  await resetState();
});

describe('pi 工具成员资格边界', () => {
  it('绑定 KB 的工具：成员被移除后 list/read 立即失效', async () => {
    const s = await seedSharedKb();
    const listTool = createListDocumentsTool(toolCtx(s.memberUserId, s.kbId));
    const readTool = createReadDocumentTool(toolCtx(s.memberUserId, s.kbId), new ToolResultBudget(8000));

    // 移除前：成员可见可读
    expect(parse(await runTool(listTool, {})).count).toBe(1);
    const read = parse(await runTool(readTool, { filename: '报销' }));
    expect(read.content).toContain('25 日');

    // owner 移除成员
    cookieJar.clear();
    await loginAs('owner@test.local');
    await expectJson(
      memberRoute.DELETE,
      'DELETE',
      `/api/kb/${s.kbId}/members/${s.memberRowId}`,
      200,
      {},
      { id: s.kbId, memberId: s.memberRowId },
    );

    // 移除后：同一绑定的工具查询读不到任何文档
    expect(parse(await runTool(listTool, {})).count).toBe(0);
    const read2 = parse(await runTool(readTool, { filename: '报销' }));
    expect(read2.error).toBeTruthy();
  });

  it('未绑定 KB 的全库模式：按成员资格过滤（与 retriever 同权）', async () => {
    const s = await seedSharedKb();

    // 成员可见共享库
    const memberList = createListDocumentsTool(toolCtx(s.memberUserId));
    expect(parse(await runTool(memberList, {})).count).toBe(1);

    // 陌生用户不可见
    cookieJar.clear();
    const stranger = await registerUser(register, { email: 'stranger@test.local' });
    const strangerList = createListDocumentsTool(toolCtx(stranger.id));
    expect(parse(await runTool(strangerList, {})).count).toBe(0);
  });
});
