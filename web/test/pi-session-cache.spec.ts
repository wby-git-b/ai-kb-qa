import { beforeEach, describe, expect, it } from 'vitest';
import {
  acquireSessionManager,
  piSessionCacheKey,
  resetSessionManagers,
} from '../lib/pi/session-cache';

describe('pi 会话缓存', () => {
  beforeEach(() => {
    resetSessionManagers();
  });

  it('同一用户的不同会话不复用 SessionManager（避免串上下文）', () => {
    const a = acquireSessionManager(piSessionCacheKey('u1', undefined, 'conv-a'));
    const b = acquireSessionManager(piSessionCacheKey('u1', undefined, 'conv-b'));

    expect(a.fresh).toBe(true);
    expect(b.fresh).toBe(true);
    expect(a.manager).not.toBe(b.manager);
  });

  it('同一会话重复请求复用 SessionManager 并标记为非首次', () => {
    const key = piSessionCacheKey('u1', 'kb1', 'conv-a');
    const first = acquireSessionManager(key);
    const second = acquireSessionManager(key);

    expect(second.manager).toBe(first.manager);
    expect(second.fresh).toBe(false);
  });
});
