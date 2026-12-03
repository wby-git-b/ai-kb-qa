import { createHash, randomBytes } from 'node:crypto';
import { UnauthorizedError } from '@ai-kb/core';
import { SignJWT, jwtVerify } from 'jose';

export interface SessionUser {
  userId: string;
  email: string;
}

export interface SessionConfig {
  secret: string;
  accessTtlSeconds: number;
  refreshTtlDays: number;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  user: { id: string; email: string };
}

/** 只依赖用到的 Prisma 方法，便于单元测试注入 fake */
export interface SessionStore {
  refreshToken: {
    create(args: {
      data: { tokenHash: string; userId: string; expiresAt: Date };
    }): Promise<unknown>;
    findUnique(args: {
      where: { tokenHash: string };
      include: { user: true };
    }): Promise<RefreshTokenRecord | null>;
    updateMany(args: {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    }): Promise<{ count: number }>;
  };
}

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  refreshExpiresAt: Date;
}

const ISSUER = 'ai-kb-qa';

export function hashRefreshToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

function secretKey(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export async function signAccessToken(
  config: SessionConfig,
  user: SessionUser,
): Promise<string> {
  return new SignJWT({ email: user.email })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.userId)
    .setIssuer(ISSUER)
    .setIssuedAt()
    .setExpirationTime(Math.floor(Date.now() / 1000) + config.accessTtlSeconds)
    .sign(secretKey(config.secret));
}

export async function verifyAccessToken(
  config: SessionConfig,
  token: string,
): Promise<SessionUser | null> {
  try {
    const { payload } = await jwtVerify(token, secretKey(config.secret), {
      issuer: ISSUER,
    });
    if (!payload.sub) return null;
    return { userId: payload.sub, email: String(payload.email ?? '') };
  } catch {
    return null;
  }
}

/** 签发 access + refresh（refresh 只落库 sha256 摘要） */
export async function createSession(
  store: SessionStore,
  config: SessionConfig,
  user: SessionUser,
): Promise<Tokens> {
  const accessToken = await signAccessToken(config, user);
  const refreshToken = randomBytes(48).toString('base64url');
  const refreshExpiresAt = new Date(
    Date.now() + config.refreshTtlDays * 24 * 60 * 60 * 1000,
  );

  await store.refreshToken.create({
    data: {
      tokenHash: hashRefreshToken(refreshToken),
      userId: user.userId,
      expiresAt: refreshExpiresAt,
    },
  });

  return { accessToken, refreshToken, refreshExpiresAt };
}

/**
 * 轮换 refresh token：
 * - 已作废的 token 再次出现 → 视为泄露，吊销该用户全部会话
 * - 过期 → 拒绝
 * - 用 updateMany(revokedAt: null) 做原子轮换，并发刷新只有一个成功
 */
export async function rotateSession(
  store: SessionStore,
  config: SessionConfig,
  rawRefresh: string,
): Promise<{ user: SessionUser; tokens: Tokens }> {
  const record = await store.refreshToken.findUnique({
    where: { tokenHash: hashRefreshToken(rawRefresh) },
    include: { user: true },
  });

  if (!record) {
    throw new UnauthorizedError('refresh token 无效');
  }

  if (record.revokedAt) {
    await store.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('refresh token 已作废');
  }

  if (record.expiresAt.getTime() <= Date.now()) {
    await store.refreshToken.updateMany({
      where: { id: record.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('refresh token 已过期');
  }

  const rotated = await store.refreshToken.updateMany({
    where: { id: record.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (rotated.count === 0) {
    // 并发刷新：另一个请求已经用掉了这个 token，按重放处理
    await store.refreshToken.updateMany({
      where: { userId: record.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    throw new UnauthorizedError('refresh token 已作废');
  }

  const user: SessionUser = { userId: record.user.id, email: record.user.email };
  const tokens = await createSession(store, config, user);
  return { user, tokens };
}

export async function revokeSession(
  store: SessionStore,
  rawRefresh: string | undefined,
): Promise<void> {
  if (!rawRefresh) return;
  await store.refreshToken.updateMany({
    where: { tokenHash: hashRefreshToken(rawRefresh), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
