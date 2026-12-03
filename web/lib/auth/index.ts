import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { NotFoundError, UnauthorizedError } from '@ai-kb/core';
import { prisma } from '../db';
import { getEnv } from '../env';
import {
  createSession,
  revokeSession,
  rotateSession,
  verifyAccessToken,
  type SessionConfig,
  type SessionStore,
  type SessionUser,
  type Tokens,
} from './session';

export { UnauthorizedError };
export type { SessionUser };

const ACCESS_COOKIE = 'session';
const REFRESH_COOKIE = 'refresh';
/** refresh cookie 只在鉴权接口上发送，减少暴露面 */
const REFRESH_PATH = '/api/auth';

const store = prisma as unknown as SessionStore;

function sessionConfig(): SessionConfig {
  const env = getEnv();
  return {
    secret: env.AUTH_SECRET,
    accessTtlSeconds: env.ACCESS_TTL_SECONDS,
    refreshTtlDays: env.REFRESH_TTL_DAYS,
  };
}

function baseCookie(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    maxAge,
  };
}

async function writeTokens(tokens: Tokens): Promise<void> {
  const jar = await cookies();
  const config = sessionConfig();
  jar.set(ACCESS_COOKIE, tokens.accessToken, {
    ...baseCookie(config.accessTtlSeconds),
    path: '/',
  });
  jar.set(REFRESH_COOKIE, tokens.refreshToken, {
    ...baseCookie(config.refreshTtlDays * 24 * 3600),
    path: REFRESH_PATH,
  });
}

/** 登录/注册成功后建立会话 */
export async function beginSession(user: SessionUser): Promise<void> {
  const config = sessionConfig();
  const tokens = await createSession(store, config, user);
  await writeTokens(tokens);
}

/** 用 refresh cookie 轮换会话；失败返回 null（不抛），由调用方决定 401 */
export async function refreshSession(): Promise<SessionUser | null> {
  const jar = await cookies();
  const raw = jar.get(REFRESH_COOKIE)?.value;
  if (!raw) return null;

  try {
    const { user, tokens } = await rotateSession(store, sessionConfig(), raw);
    await writeTokens(tokens);
    return user;
  } catch {
    await clearAuthCookies();
    return null;
  }
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  const raw = jar.get(REFRESH_COOKIE)?.value;
  await revokeSession(store, raw).catch(() => undefined);
  await clearAuthCookies();
}

export async function clearAuthCookies(): Promise<void> {
  const jar = await cookies();
  jar.delete({ name: ACCESS_COOKIE, path: '/' });
  jar.delete({ name: REFRESH_COOKIE, path: REFRESH_PATH });
}

/** 从 access cookie 解析当前用户；未登录/过期返回 null（客户端会自动刷新重试） */
export async function getSessionUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  return verifyAccessToken(sessionConfig(), token);
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

export function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: '未登录或登录已过期', code: 'unauthorized' },
    { status: 401 },
  );
}

/** 包装受保护路由：未登录 401，其余异常交给 withRoute 统一处理 */
export async function withAuth(
  handler: (user: SessionUser) => Promise<NextResponse>,
): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  return handler(user);
}

/** 校验知识库归属，越权与不存在统一按 404 处理（不泄露资源是否存在） */
export async function requireKb(userId: string, kbId: string) {
  const kb = await prisma.knowledgeBase.findFirst({
    where: { id: kbId, ownerId: userId },
  });
  if (!kb) throw new NotFoundError('知识库不存在');
  return kb;
}
