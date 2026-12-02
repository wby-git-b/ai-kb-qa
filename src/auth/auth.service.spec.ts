import { ConflictException, UnauthorizedException } from '@nestjs/common';
import { jest } from '@jest/globals';
import { AuthService } from './auth.service';

// 宽松 mock 工厂：绕开 fn() 默认推断出的 never 参数
const fn = () => jest.fn<(...args: any[]) => any>();
type AnyMock = ReturnType<typeof fn>;

describe('AuthService', () => {
  let service: AuthService;
  let prisma: {
    user: { findUnique: AnyMock; create: AnyMock };
    refreshToken: {
      findUnique: AnyMock;
      create: AnyMock;
      update: AnyMock;
      updateMany: AnyMock;
    };
  };
  let jwt: { signAsync: AnyMock };

  const user = {
    id: 'u1',
    email: 'a@b.com',
    passwordHash: '$2a$10$fakehash',
    name: 'tester',
    createdAt: new Date(),
  };

  beforeEach(() => {
    prisma = {
      user: {
        findUnique: fn(),
        create: fn().mockResolvedValue(user),
      },
      refreshToken: {
        findUnique: fn(),
        create: fn().mockResolvedValue({}),
        update: fn().mockResolvedValue({}),
        updateMany: fn().mockResolvedValue({ count: 1 }),
      },
    };
    jwt = { signAsync: fn().mockResolvedValue('access-jwt') };
    const config = {
      get: jest.fn((key: string) =>
        key === 'JWT_REFRESH_TTL_DAYS' ? '7' : undefined,
      ),
    };
    service = new AuthService(prisma as never, jwt as never, config as never);
  });

  it('注册：重复邮箱抛 ConflictException', async () => {
    prisma.user.findUnique.mockResolvedValue(user);
    await expect(
      service.register({ email: 'a@b.com', password: '12345678' }),
    ).rejects.toThrow(ConflictException);
  });

  it('注册：成功返回 token 且 refresh 落库为哈希', async () => {
    prisma.user.findUnique.mockResolvedValue(null);
    const result = await service.register({
      email: 'a@b.com',
      password: '12345678',
    });

    expect(result.accessToken).toBe('access-jwt');
    expect(result.refreshToken).toBeTruthy();
    expect(result.user).not.toHaveProperty('passwordHash');

    const created = prisma.refreshToken.create.mock.calls[0][0].data;
    expect(created.tokenHash).not.toBe(result.refreshToken);
    expect(created.tokenHash).toHaveLength(64); // sha256 hex
    expect(created.expiresAt.getTime()).toBeGreaterThan(Date.now());
  });

  it('登录：密码错误抛 UnauthorizedException', async () => {
    prisma.user.findUnique.mockResolvedValue(user);
    await expect(
      service.login({ email: 'a@b.com', password: 'wrong-password' }),
    ).rejects.toThrow(UnauthorizedException);
  });

  it('refresh：轮换——旧 token 作废并签发新的一对', async () => {
    prisma.user.findUnique.mockResolvedValue(null); // register path unused
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'r1',
      tokenHash: 'h',
      userId: 'u1',
      revokedAt: null,
      expiresAt: new Date(Date.now() + 1000),
      user,
    });

    const result = await service.refresh('old-refresh-token');

    expect(result.accessToken).toBe('access-jwt');
    expect(result.refreshToken).toBeTruthy();
    expect(prisma.refreshToken.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: 'r1' },
        data: { revokedAt: expect.any(Date) },
      }),
    );
    expect(prisma.refreshToken.create).toHaveBeenCalledTimes(1);
  });

  it('refresh：重放已作废 token → 吊销该用户全部会话并 401', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'r1',
      tokenHash: 'h',
      userId: 'u1',
      revokedAt: new Date(),
      expiresAt: new Date(Date.now() + 1000),
      user,
    });

    await expect(service.refresh('replayed-token')).rejects.toThrow(
      UnauthorizedException,
    );
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { userId: 'u1', revokedAt: null },
      }),
    );
    expect(prisma.refreshToken.create).not.toHaveBeenCalled();
  });

  it('refresh：过期 token 拒绝', async () => {
    prisma.refreshToken.findUnique.mockResolvedValue({
      id: 'r1',
      tokenHash: 'h',
      userId: 'u1',
      revokedAt: null,
      expiresAt: new Date(Date.now() - 1000),
      user,
    });
    await expect(service.refresh('expired')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('logout：将匹配的 refresh token 置为作废', async () => {
    await service.logout('some-token');
    expect(prisma.refreshToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { revokedAt: expect.any(Date) },
      }),
    );
  });
});
