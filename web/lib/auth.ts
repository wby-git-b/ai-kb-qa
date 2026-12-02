import { compare, hash } from 'bcryptjs';
import { cookies } from 'next/headers';
import { SignJWT, jwtVerify } from 'jose';
import { NextResponse } from 'next/server';
import { prisma } from './db';

const COOKIE_NAME = 'session';
const SESSION_DAYS = 7;

const secret = () => new TextEncoder().encode(process.env.AUTH_SECRET ?? 'dev-secret');

export interface SessionUser {
  userId: string;
  email: string;
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, 10);
}

export async function verifyPassword(password: string, passwordHash: string): Promise<boolean> {
  return compare(password, passwordHash);
}

export async function signSession(user: SessionUser): Promise<string> {
  return new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());
}

export async function setSessionCookie(token: string): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 3600,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}

/** 从 cookie 解析当前登录用户；未登录返回 null */
export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  const token = store.get(COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret());
    if (!payload.sub) return null;
    return { userId: payload.sub, email: String(payload.email ?? '') };
  } catch {
    return null;
  }
}

/** 要求登录，否则抛 401（路由里直接 try/catch 或用 requireUserOr401） */
export async function requireUser(): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) {
    throw new UnauthorizedError();
  }
  return user;
}

export class UnauthorizedError extends Error {
  constructor() {
    super('未登录或登录已过期');
  }
}

export function unauthorized(): NextResponse {
  return NextResponse.json(
    { error: '未登录或登录已过期' },
    { status: 401 },
  );
}

/** 统一包装受保护路由：未登录直接 401，业务错误 500 */
export async function withAuth(
  handler: (user: SessionUser) => Promise<NextResponse>,
): Promise<NextResponse> {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  try {
    return await handler(user);
  } catch (err) {
    if (err instanceof UnauthorizedError) return unauthorized();
    const message = err instanceof Error ? err.message : '服务器内部错误';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** 校验知识库归属 */
export async function requireKb(userId: string, kbId: string) {
  const kb = await prisma.knowledgeBase.findFirst({
    where: { id: kbId, ownerId: userId },
  });
  if (!kb) throw new Error('知识库不存在');
  return kb;
}
