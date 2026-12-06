/**
 * 集成测试请求工具：直接调用 Next.js route handler（进程内），
 * cookie 走 next-headers-mock 的 jar，形态与浏览器行为一致。
 */
import { vi } from 'vitest';
import { prisma } from '@/lib/db';
import { cookieJar, requestHeaders } from './next-headers-mock';
import { flushTestRedis, truncateTestDatabase } from './test-db';

export const ORIGIN = 'http://localhost:3100';

type FetchInit = {
  body?: unknown;
  form?: FormData;
  headers?: Record<string, string>;
  /** 模拟跨站写请求（CSRF 同源校验的反例） */
  origin?: string;
  /** 覆盖 Host 头；配合 origin 做跨源拒绝测试 */
  host?: string;
};

function buildRequest(method: string, path: string, init: FetchInit = {}): Request {
  const headers = new Headers(init.headers);
  if (init.origin) headers.set('origin', init.origin);
  if (init.host) headers.set('host', init.host);

  let body: BodyInit | undefined;
  if (init.form) {
    body = init.form;
  } else if (init.body !== undefined) {
    headers.set('content-type', 'application/json');
    body = JSON.stringify(init.body);
  }

  return new Request(`http://localhost:3100${path}`, { method, headers, body });
}

/** 调用 route handler 并返回 Response */
export async function call(
  handler: (...args: never[]) => Promise<Response>,
  method: string,
  path: string,
  init: FetchInit = {},
  routeParams?: Record<string, string>,
): Promise<Response> {
  const req = buildRequest(method, path, init);
  // 把请求头同步给 next/headers mock：route 内 headers() 能看到 Authorization 等
  requestHeaders.clear();
  req.headers.forEach((value, name) => requestHeaders.set(name, value));
  const fn = handler as unknown as (
    req: Request,
    ctx?: { params: Promise<Record<string, string>> },
  ) => Promise<Response>;
  if (routeParams === undefined) return fn(req);
  return fn(req, { params: Promise.resolve(routeParams) });
}

/** JSON 请求 + 断言状态码，返回解析后的 body */
export async function expectJson<T>(
  handler: (...args: never[]) => Promise<Response>,
  method: string,
  path: string,
  status: number,
  init: FetchInit = {},
  routeParams?: Record<string, string>,
): Promise<T> {
  const res = await call(handler, method, path, init, routeParams);
  const text = await res.text();
  expectStatus(res.status, status, text);
  return JSON.parse(text) as T;
}

function expectStatus(actual: number, expected: number, bodyText: string): void {
  if (actual !== expected) {
    throw new Error(`期望 HTTP ${expected}，实际 ${actual}：${bodyText.slice(0, 300)}`);
  }
}

export interface TestUser {
  id: string;
  email: string;
  password: string;
  name: string;
}

/** 注册并登录新用户（jar 里留下 session/refresh cookie） */
export async function registerUser(
  registerHandler: (...args: never[]) => Promise<Response>,
  overrides: Partial<{ email: string; password: string; name: string }> = {},
): Promise<TestUser> {
  const email = overrides.email ?? `user-${crypto.randomUUID().slice(0, 8)}@test.local`;
  const password = overrides.password ?? 'password-123';
  const name = overrides.name ?? '测试用户';
  const created = await expectJson<{ id: string; email: string; name: string }>(
    registerHandler,
    'POST',
    '/api/auth/register',
    201,
    { body: { email, password, name } },
  );
  return { id: created.id, email: created.email, password, name: created.name };
}

/** 每个用例前重置：清库 + 清 Redis + 清 cookie jar */
export async function resetState(): Promise<void> {
  cookieJar.clear();
  requestHeaders.clear();
  await truncateTestDatabase();
  await flushTestRedis();
}

/**
 * 入库已转后台任务（上传/重试立即返回 PROCESSING）：
 * 轮询等文档到终态并返回最终记录，避免测试假红。
 */
export async function waitForDocSettled(docId: string, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const doc = await prisma.document.findUnique({ where: { id: docId } });
    if (doc && doc.status !== 'PROCESSING' && doc.status !== 'PENDING') return doc;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`文档 ${docId} 入库超时未达终态`);
}

/** 收尾：断开 Prisma，避免 vitest 进程被连接池挂住 */
export async function closeDb(): Promise<void> {
  await prisma.$disconnect();
  await vi.resetModules();
}
