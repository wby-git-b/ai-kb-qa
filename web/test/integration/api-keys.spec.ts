/**
 * API Key / Bearer 鉴权集成测试：
 * 创建（明文仅一次）、Bearer 与会话等效、撤销失效、key 不能管理 key。
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as registerRoute from '@/app/api/auth/register/route';
import * as keyItemRoute from '@/app/api/keys/[keyId]/route';
import * as keysRoute from '@/app/api/keys/route';
import * as kbRoute from '@/app/api/kb/route';
import { expectJson, registerUser, resetState } from '../helpers/api';
import { cookieJar } from '../helpers/next-headers-mock';

vi.mock('next/headers', async () => await import('../helpers/next-headers-mock'));

const register = registerRoute.POST;

interface CreatedKey {
  id: string;
  name: string;
  prefix: string;
  key: string;
}

function bearer(key: string) {
  return { headers: { authorization: `Bearer ${key}` } };
}

async function createKey(name: string): Promise<CreatedKey> {
  return expectJson<CreatedKey>(keysRoute.POST, 'POST', '/api/keys', 201, {
    body: { name },
  });
}

beforeEach(async () => {
  await resetState();
});

describe('API Key / Bearer 鉴权', () => {
  it('创建返回明文一次，列表只回 prefix', async () => {
    await registerUser(register, { email: 'dev@test.local' });
    const created = await createKey('CI 脚本');
    expect(created.key.startsWith('ak_')).toBe(true);
    expect(created.prefix).toBe(created.key.slice(0, 7));

    const list = await expectJson<{ keys: Array<{ id: string; name: string; prefix: string; lastUsedAt: string | null }> }>(
      keysRoute.GET,
      'GET',
      '/api/keys',
      200,
    );
    expect(list.keys).toHaveLength(1);
    expect(list.keys[0]).toMatchObject({ id: created.id, name: 'CI 脚本', prefix: created.prefix });
    // 明文绝不出现在列表里
    expect(JSON.stringify(list)).not.toContain(created.key);
  });

  it('Bearer 与登录态等效：读写 API 都通，数据归属同一用户', async () => {
    const user = await registerUser(register, { email: 'dev@test.local' });
    const created = await createKey('脚本');
    cookieJar.clear(); // 之后只带 Bearer，不带 cookie

    await expectJson(kbRoute.POST, 'POST', '/api/kb', 201, {
      body: { name: 'Key 建的库' },
      ...bearer(created.key),
    });
    const list = await expectJson<Array<{ id: string; name: string; ownerId: string }>>(
      kbRoute.GET,
      'GET',
      '/api/kb',
      200,
      bearer(created.key),
    );
    expect(list).toMatchObject([{ name: 'Key 建的库', ownerId: user.id }]);
  });

  it('无效 / 已撤销的 key 一律 401，浏览器会话不受影响', async () => {
    await registerUser(register, { email: 'dev@test.local' });
    const created = await createKey('待撤销');

    // 无效 key 探测业务接口（/api/keys 是仅 cookie 通道，不看 Bearer，探测要走 requireUser 通道）
    await expectJson(kbRoute.GET, 'GET', '/api/kb', 401, bearer('ak_not-a-real-key'));
    await expectJson(kbRoute.GET, 'GET', '/api/kb', 401, bearer('garbage'));

    // 会话撤销 key → 之后 Bearer 立即失效
    await expectJson(keyItemRoute.DELETE, 'DELETE', `/api/keys/${created.id}`, 200, {}, {
      keyId: created.id,
    });
    await expectJson(kbRoute.GET, 'GET', '/api/kb', 401, bearer(created.key));

    // 撤销只影响 key，浏览器会话照常
    const list = await expectJson<{ keys: unknown[] }>(keysRoute.GET, 'GET', '/api/keys', 200);
    expect(list.keys).toHaveLength(0);
  });

  it('key 不能管理 key——创建/撤销必须走浏览器会话', async () => {
    await registerUser(register, { email: 'dev@test.local' });
    const created = await createKey('越权测试');
    cookieJar.clear();

    await expectJson(keysRoute.POST, 'POST', '/api/keys', 401, {
      body: { name: '偷偷建 key' },
      ...bearer(created.key),
    });
    await expectJson(keyItemRoute.DELETE, 'DELETE', `/api/keys/${created.id}`, 401, {
      ...bearer(created.key),
    }, { keyId: created.id });
  });

  it('不能撤销别人的 key', async () => {
    await registerUser(register, { email: 'dev@test.local' });
    const mine = await createKey('我的');

    cookieJar.clear();
    await registerUser(register, { email: 'other@test.local' });
    await expectJson(keyItemRoute.DELETE, 'DELETE', `/api/keys/${mine.id}`, 404, {}, {
      keyId: mine.id,
    });
  });
});
