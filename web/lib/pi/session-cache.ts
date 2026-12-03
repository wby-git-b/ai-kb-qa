import { SessionManager } from '@earendil-works/pi-coding-agent';

const SESSION_TTL_MS = 30 * 60 * 1000;
const SESSION_MAX = 50;

interface CacheEntry {
  manager: SessionManager;
  at: number;
}

const sessionManagers = new Map<string, CacheEntry>();

/**
 * pi 会话上下文归属：只有同一会话才能复用同一个 in-memory 会话树。
 * 必须带 conversationId，否则同一用户的不同会话会共享上下文（串会话）。
 */
export function piSessionCacheKey(
  userId: string,
  knowledgeBaseId: string | undefined,
  conversationId: string,
): string {
  return `${userId}:${knowledgeBaseId ?? 'all'}:${conversationId}`;
}

/** 取（或创建）某会话的 SessionManager；fresh 表示没有可复用上下文 */
export function acquireSessionManager(cacheKey: string): {
  manager: SessionManager;
  fresh: boolean;
} {
  const hit = sessionManagers.get(cacheKey);
  if (hit && Date.now() - hit.at < SESSION_TTL_MS) {
    hit.at = Date.now();
    return { manager: hit.manager, fresh: false };
  }
  if (sessionManagers.size >= SESSION_MAX) {
    // 淘汰最久未用
    let oldestKey: string | null = null;
    let oldestAt = Infinity;
    for (const [key, value] of sessionManagers) {
      if (value.at < oldestAt) {
        oldestAt = value.at;
        oldestKey = key;
      }
    }
    if (oldestKey) sessionManagers.delete(oldestKey);
  }
  const manager = SessionManager.inMemory();
  sessionManagers.set(cacheKey, { manager, at: Date.now() });
  return { manager, fresh: true };
}

/** 仅供测试：清空进程内会话缓存 */
export function resetSessionManagers(): void {
  sessionManagers.clear();
}
