import { cookies, headers } from 'next/headers';
import { NextResponse } from 'next/server';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '@ai-kb/core';
import { hashApiKey, looksLikeApiKey } from '../api-keys';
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
/** refresh cookie 名；改密吊销他处会话时需读取它以保留当前会话 */
export const REFRESH_COOKIE = 'refresh';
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
  // COOKIE_SECURE 显式开关：默认 production 即开启；
  // 纯 HTTP 自托管（无 TLS 的演示机）需显式设 false，否则浏览器不回传 cookie
  const flag = process.env.COOKIE_SECURE;
  const secure =
    flag !== undefined && flag !== '' ? flag === 'true' : process.env.NODE_ENV === 'production';
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure,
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

/** 仅从 access cookie 解析当前用户；未登录/过期返回 null（客户端会自动刷新重试） */
async function verifyCookieUser(): Promise<SessionUser | null> {
  const jar = await cookies();
  const token = jar.get(ACCESS_COOKIE)?.value;
  if (!token) return null;
  return verifyAccessToken(sessionConfig(), token);
}

/**
 * Bearer API Key 旁路（程序化访问）：Authorization: Bearer ak_...
 * - 没带 Bearer → undefined，回落 cookie 会话
 * - 带了但无效/已撤销 → null，直接 401（不静默回落，避免误用旧 key 还"莫名成功"）
 */
async function userFromApiKey(): Promise<SessionUser | null | undefined> {
  const raw = (await headers()).get('authorization') ?? '';
  const match = /^Bearer\s+(\S+)$/i.exec(raw);
  if (!match) return undefined;
  const key = match[1];
  if (!looksLikeApiKey(key)) return null;

  const row = await prisma.apiKey.findUnique({ where: { keyHash: hashApiKey(key) } });
  if (!row || row.revokedAt) return null;
  const user = await prisma.user.findUnique({ where: { id: row.userId } });
  if (!user) return null;
  // 最近使用时间：审计/清理依据，失败不影响鉴权
  void prisma.apiKey
    .update({ where: { id: row.id }, data: { lastUsedAt: new Date() } })
    .catch(() => undefined);
  return { userId: user.id, email: user.email };
}

export async function getSessionUser(): Promise<SessionUser | null> {
  const viaKey = await userFromApiKey();
  if (viaKey !== undefined) return viaKey;
  return verifyCookieUser();
}

export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new UnauthorizedError();
  return user;
}

/**
 * 仅 cookie 会话可调用：API Key 管理等敏感接口用——
 * 禁止"key 生 key"，凭证的创建/撤销必须走浏览器会话。
 */
export async function requireSessionUser(): Promise<SessionUser> {
  const user = await verifyCookieUser();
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

/** 知识库角色等级：owner > editor > viewer */
export type KbRoleName = 'viewer' | 'editor' | 'owner';

const ROLE_RANK: Record<KbRoleName, number> = { viewer: 1, editor: 2, owner: 3 };

export interface KbAccess {
  kb: { id: string; ownerId: string; name: string; description: string | null };
  role: KbRoleName;
}

/**
 * 校验知识库访问权（owner / 成员）：
 * - 非成员与不存在统一 404（不泄露资源是否存在）
 * - 成员但角色不足 403（此时存在性对本人已不是秘密，明示原因更有用）
 */
export async function requireKbAccess(
  userId: string,
  kbId: string,
  min: KbRoleName = 'viewer',
): Promise<KbAccess> {
  const kb = await prisma.knowledgeBase.findFirst({
    where: { id: kbId },
    include: { members: { where: { userId }, select: { role: true } } },
  });
  if (!kb) throw new NotFoundError('知识库不存在');

  const role: KbRoleName | null =
    kb.ownerId === userId ? 'owner' : (kb.members[0]?.role ?? null);
  if (!role) throw new NotFoundError('知识库不存在');

  if (ROLE_RANK[role] < ROLE_RANK[min]) {
    throw new ForbiddenError(
      min === 'owner' ? '仅知识库所有者可执行该操作' : '当前角色无权限执行该操作',
    );
  }

  return {
    kb: { id: kb.id, ownerId: kb.ownerId, name: kb.name, description: kb.description },
    role,
  };
}

/** 校验知识库归属，越权与不存在统一按 404 处理（不泄露资源是否存在） */
export async function requireKb(userId: string, kbId: string) {
  const { kb } = await requireKbAccess(userId, kbId, 'viewer');
  return prisma.knowledgeBase.findUniqueOrThrow({ where: { id: kb.id } });
}
