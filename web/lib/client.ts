'use client';

/** 底层请求：统一 same-origin，保证 cookie 会被带上 */
async function rawFetch(path: string, init?: RequestInit): Promise<Response> {
  return fetch('/api' + path, { ...init, credentials: 'same-origin' });
}

let refreshing: Promise<boolean> | null = null;

/** 并发请求共享同一次刷新，避免重复轮换触发重放检测 */
async function tryRefresh(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch('/api/auth/refresh', {
      method: 'POST',
      credentials: 'same-origin',
    })
      .then((res) => res.ok)
      .catch(() => false)
      .finally(() => {
        refreshing = null;
      });
  }
  return refreshing;
}

export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  let res = await rawFetch(path, init);

  // access token 过期 → 自动刷新一次并重试原请求
  if (res.status === 401 && !path.startsWith('/auth/')) {
    const ok = await tryRefresh();
    if (ok) {
      res = await rawFetch(path, init);
    }
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return data as T;
}
