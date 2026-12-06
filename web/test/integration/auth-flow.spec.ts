/**
 * 鉴权链路集成测试：注册/登录/轮换/重放检测/登出，
 * 连真实 Postgres（RefreshToken 落库）+ 真实 Redis（限流）。
 */
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as loginRoute from '@/app/api/auth/login/route';
import * as logoutRoute from '@/app/api/auth/logout/route';
import * as meRoute from '@/app/api/auth/me/route';
import * as refreshRoute from '@/app/api/auth/refresh/route';
import * as registerRoute from '@/app/api/auth/register/route';
import * as kbRoute from '@/app/api/kb/route';
import { prisma } from '@/lib/db';
import { call, expectJson, registerUser, resetState, ORIGIN } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;
const login = loginRoute.POST;
const logout = logoutRoute.POST;
const refresh = refreshRoute.POST;
const me = meRoute.GET;

beforeAll(() => {
  expect(typeof register).toBe('function');
});

beforeEach(async () => {
  await resetState();
});

describe('注册 / 登录', () => {
  it('注册成功：返回用户信息，session/refresh cookie 入 jar，/me 可查', async () => {
    const user = await registerUser(register);

    const jar = cookieJar.snapshot();
    expect(jar.session).toBeTruthy();
    expect(jar.refresh).toBeTruthy();

    const profile = await expectJson<{ email: string }>(me, 'GET', '/api/auth/me', 200);
    expect(profile.email).toBe(user.email);
  });

  it('重复注册返回 409', async () => {
    await registerUser(register, { email: 'dup@test.local' });
    const res = await call(register, 'POST', '/api/auth/register', {
      body: { email: 'dup@test.local', password: 'password-123' },
    });
    expect(res.status).toBe(409);
  });

  it('弱密码 / 非法邮箱返回 400 且带字段级详情', async () => {
    const body = await expectJson<{ code: string; details?: { fields: unknown[] } }>(
      register,
      'POST',
      '/api/auth/register',
      400,
      { body: { email: 'not-an-email', password: 'short' } },
    );
    expect(body.code).toBe('param_invalid');
    expect(body.details?.fields).toHaveLength(2);
  });

  it('登录失败统一文案，不区分账号不存在与密码错误（防枚举）', async () => {
    await registerUser(register, { email: 'known@test.local', password: 'password-123' });

    const wrongPassword = await call(login, 'POST', '/api/auth/login', {
      body: { email: 'known@test.local', password: 'wrong-password' },
    });
    const noSuchUser = await call(login, 'POST', '/api/auth/login', {
      body: { email: 'ghost@test.local', password: 'whatever-123' },
    });

    const textA = await wrongPassword.text();
    const textB = await noSuchUser.text();
    expect(wrongPassword.status).toBe(401);
    expect(noSuchUser.status).toBe(401);
    expect(JSON.parse(textA).error).toBe(JSON.parse(textB).error);
  });

  it('登录成功签发新的会话 cookie', async () => {
    await registerUser(register, { email: 're@test.local', password: 'password-123' });
    cookieJar.clear();

    await expectJson(login, 'POST', '/api/auth/login', 200, {
      body: { email: 're@test.local', password: 'password-123' },
    });
    expect(cookieJar.snapshot().session).toBeTruthy();
    expect(cookieJar.snapshot().refresh).toBeTruthy();
  });

  it('跨源写请求被同源校验拒绝（403）', async () => {
    const res = await call(register, 'POST', '/api/auth/register', {
      body: { email: 'csrf@test.local', password: 'password-123' },
      origin: 'http://evil.example',
      host: 'localhost:3100',
    });
    expect(res.status).toBe(403);
    const body = await res.json();
    expect((body as { code: string }).code).toBe('bad_origin');
  });

  it('未登录访问受保护接口返回 401', async () => {
    const res = await call(kbRoute.GET, 'GET', '/api/kb');
    expect(res.status).toBe(401);
  });
});

describe('refresh 轮换与重放检测', () => {
  it('refresh 成功后旧 token 立即作废', async () => {
    await registerUser(register);
    const oldRefresh = cookieJar.get('refresh')!;

    await expectJson(refresh, 'POST', '/api/auth/refresh', 200);
    const rotated = cookieJar.get('refresh')!;
    expect(rotated).not.toBe(oldRefresh);

    // 拿旧 token 再刷一次 → 失败
    cookieJar.set('refresh', oldRefresh);
    const replay = await call(refresh, 'POST', '/api/auth/refresh');
    expect(replay.status).toBe(401);
  });

  it('重放已轮换的 token 视为泄露：吊销该用户全部会话', async () => {
    await registerUser(register);
    const r1 = cookieJar.get('refresh')!;

    await expectJson(refresh, 'POST', '/api/auth/refresh', 200);
    const r2 = cookieJar.get('refresh')!;
    expect(r2).not.toBe(r1);

    // 攻击者重放 r1 → 触发全量吊销
    cookieJar.set('refresh', r1);
    await expectJson(refresh, 'POST', '/api/auth/refresh', 401);

    // 合法的 r2 也一并失效
    cookieJar.set('refresh', r2);
    await expectJson(refresh, 'POST', '/api/auth/refresh', 401);
  });

  it('登出后 refresh 服务端立即失效', async () => {
    await registerUser(register);
    const r1 = cookieJar.get('refresh')!;

    await expectJson(logout, 'POST', '/api/auth/logout', 200);
    expect(cookieJar.snapshot().session).toBeUndefined();

    cookieJar.set('refresh', r1);
    await expectJson(refresh, 'POST', '/api/auth/refresh', 401);
  });

  it('无 refresh cookie 刷新返回 401', async () => {
    await registerUser(register);
    cookieJar.clear();
    await expectJson(refresh, 'POST', '/api/auth/refresh', 401);
  });
});

describe('限流（真实 Redis）', () => {
  it('登录接口超过窗口限额返回 429', async () => {
    await registerUser(register, { email: 'rl@test.local', password: 'password-123' });
    cookieJar.clear();

    let lastStatus = 0;
    for (let i = 0; i < 12; i++) {
      const res = await call(login, 'POST', '/api/auth/login', {
        body: { email: 'rl@test.local', password: 'wrong-password' },
      });
      lastStatus = res.status;
      await res.arrayBuffer();
      if (lastStatus === 429) break;
    }
    expect(lastStatus).toBe(429);
  });
});

describe('改密码会话吊销', () => {
  it('改密码后其余会话全部失效，当前会话保留', async () => {
    const user = await registerUser(register, { email: 'pwd@test.local' });

    // 模拟"被窃取的另一会话"（另一台设备上的 refresh token）
    const stolen = await prisma.refreshToken.create({
      data: {
        userId: user.id,
        tokenHash: 'stolen-token-hash',
        expiresAt: new Date(Date.now() + 24 * 3600 * 1000),
      },
    });

    await expectJson(meRoute.PATCH, 'PATCH', '/api/auth/me', 200, {
      body: { currentPassword: 'password-123', newPassword: 'new-password-456' },
    });

    const stolenAfter = await prisma.refreshToken.findUniqueOrThrow({ where: { id: stolen.id } });
    expect(stolenAfter.revokedAt).not.toBeNull();

    // 当前会话不受影响
    const profile = await expectJson<{ email: string }>(me, 'GET', '/api/auth/me', 200);
    expect(profile.email).toBe(user.email);
  });
});

describe('问答偏好落库', () => {
  it('PATCH 偏好 → GET 返回，部分更新保留其余字段', async () => {
    const user = await registerUser(register, { email: 'prefs@test.local' });

    // 初始默认
    let profile = await expectJson<{ prefs: { mode: string; topK: number } }>(
      me,
      'GET',
      '/api/auth/me',
      200,
    );
    expect(profile.prefs).toEqual({ mode: 'auto', topK: 5 });

    // 全量设置
    await expectJson(meRoute.PATCH, 'PATCH', '/api/auth/me', 200, {
      body: { prefs: { mode: 'pi', topK: 8 } },
    });
    profile = await expectJson(me, 'GET', '/api/auth/me', 200);
    expect(profile.prefs).toEqual({ mode: 'pi', topK: 8 });

    // 部分更新：只改 topK，mode 保留
    await expectJson(meRoute.PATCH, 'PATCH', '/api/auth/me', 200, {
      body: { prefs: { topK: 3 } },
    });
    profile = await expectJson(me, 'GET', '/api/auth/me', 200);
    expect(profile.prefs).toEqual({ mode: 'pi', topK: 3 });

    // 落库形态：User.prefs JSON
    const row = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
    expect(row.prefs).toEqual({ mode: 'pi', topK: 3 });
  });
});
