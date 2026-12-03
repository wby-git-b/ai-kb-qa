import { describe, expect, it, vi } from 'vitest';
import { UnauthorizedError } from '@ai-kb/core';
import {
  createSession,
  hashRefreshToken,
  revokeSession,
  rotateSession,
  verifyAccessToken,
  type RefreshTokenRecord,
  type SessionConfig,
  type SessionStore,
} from '@/lib/auth/session';

const config: SessionConfig = {
  secret: 'test-secret-test-secret-test-secret',
  accessTtlSeconds: 900,
  refreshTtlDays: 7,
};

const user = { userId: 'u1', email: 'a@b.com' };

interface StoreHarness {
  store: SessionStore;
  created: Array<{ tokenHash: string; userId: string; expiresAt: Date }>;
  updateMany: Array<{ where: Record<string, unknown>; data: Record<string, unknown> }>;
}

function makeStore(options: {
  record?: RefreshTokenRecord | null;
  rotateCount?: number;
} = {}): StoreHarness {
  const created: StoreHarness['created'] = [];
  const updateMany: StoreHarness['updateMany'] = [];

  const store: SessionStore = {
    refreshToken: {
      create: async (args) => {
        created.push(args.data);
        return {};
      },
      findUnique: async () => options.record ?? null,
      updateMany: async (args) => {
        updateMany.push(args);
        // 第一次调用是"轮换"，可用 rotateCount 模拟并发抢跑
        const isRotate = args.where.id === 'r1';
        const count = isRotate ? (options.rotateCount ?? 1) : 0;
        return { count };
      },
    },
  };
  return { store, created, updateMany };
}

const validRecord: RefreshTokenRecord = {
  id: 'r1',
  userId: 'u1',
  tokenHash: 'h',
  expiresAt: new Date(Date.now() + 60_000),
  revokedAt: null,
  user: { id: 'u1', email: 'a@b.com' },
};

describe('createSession', () => {
  it('refresh token 只落库 sha256 摘要，长度 64', async () => {
    const { store, created } = makeStore();
    const tokens = await createSession(store, config, user);

    expect(tokens.refreshToken).toBeTruthy();
    expect(created).toHaveLength(1);
    expect(created[0].tokenHash).not.toBe(tokens.refreshToken);
    expect(created[0].tokenHash).toHaveLength(64);
    expect(created[0].tokenHash).toBe(hashRefreshToken(tokens.refreshToken));
    expect(created[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('签发的 access token 可被验签', async () => {
    const { store } = makeStore();
    const tokens = await createSession(store, config, user);
    const session = await verifyAccessToken(config, tokens.accessToken);
    expect(session).toEqual(user);
  });
});

describe('verifyAccessToken', () => {
  it('密钥不匹配返回 null', async () => {
    const { store } = makeStore();
    const tokens = await createSession(store, config, user);
    const session = await verifyAccessToken(
      { ...config, secret: 'another-secret-another-secret-32' },
      tokens.accessToken,
    );
    expect(session).toBeNull();
  });

  it('非法 token 返回 null 而不是抛错', async () => {
    expect(await verifyAccessToken(config, 'not-a-jwt')).toBeNull();
  });
});

describe('rotateSession', () => {
  it('正常轮换：旧 token 作废并签发新的一对', async () => {
    const { store, created, updateMany } = makeStore({ record: validRecord });
    const result = await rotateSession(store, config, 'old-refresh');

    expect(result.user).toEqual(user);
    expect(result.tokens.refreshToken).toBeTruthy();
    expect(updateMany[0]).toMatchObject({
      where: { id: 'r1', revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
    expect(created).toHaveLength(1);
  });

  it('重放已作废 token → 吊销该用户全部会话并 401', async () => {
    const { store, created, updateMany } = makeStore({
      record: { ...validRecord, revokedAt: new Date() },
    });

    await expect(rotateSession(store, config, 'replayed')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(created).toHaveLength(0);
    expect(updateMany[0]).toMatchObject({
      where: { userId: 'u1', revokedAt: null },
    });
  });

  it('过期 token 拒绝且不签发新令牌', async () => {
    const { store, created } = makeStore({
      record: { ...validRecord, expiresAt: new Date(Date.now() - 1000) },
    });

    await expect(rotateSession(store, config, 'expired')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(created).toHaveLength(0);
  });

  it('不存在的 token 拒绝', async () => {
    const { store } = makeStore({ record: null });
    await expect(rotateSession(store, config, 'nope')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
  });

  it('并发刷新：轮换被抢跑时按重放处理', async () => {
    const { store, created, updateMany } = makeStore({
      record: validRecord,
      rotateCount: 0,
    });

    await expect(rotateSession(store, config, 'raced')).rejects.toBeInstanceOf(
      UnauthorizedError,
    );
    expect(created).toHaveLength(0);
    // 第二次 updateMany 才是全量吊销
    expect(updateMany.at(-1)).toMatchObject({
      where: { userId: 'u1', revokedAt: null },
    });
  });
});

describe('revokeSession', () => {
  it('按摘要作废对应 token', async () => {
    const { store, updateMany } = makeStore();
    const spy = vi.spyOn(store.refreshToken, 'updateMany');
    await revokeSession(store, 'raw-token');

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { tokenHash: hashRefreshToken('raw-token'), revokedAt: null },
      }),
    );
    expect(updateMany).toHaveLength(1);
  });

  it('没有 cookie 时静默返回', async () => {
    const { store, updateMany } = makeStore();
    await revokeSession(store, undefined);
    expect(updateMany).toHaveLength(0);
  });
});
