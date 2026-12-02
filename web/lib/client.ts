'use client';

/** 客户端 fetch 封装：统一 JSON 处理与错误抛出 */
export async function api<T = unknown>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch('/api' + path, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error ?? `HTTP ${res.status}`);
  }
  return data as T;
}
