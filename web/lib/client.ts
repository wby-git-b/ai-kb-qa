'use client';

/** 带状态码与错误码的 API 错误：调用方可按 code/status 判断，不依赖文案 */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** 未登录判定（统一走这里，禁止再用中文文案 includes 匹配） */
export function isUnauthorized(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 401 || err.code === 'unauthorized');
}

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
    const body = data as { error?: string; code?: string };
    throw new ApiError(body.error ?? `HTTP ${res.status}`, res.status, body.code);
  }
  return data as T;
}

/** 带上传进度的表单请求（fetch 不支持 upload progress，走 XHR） */
export function apiUpload<T = unknown>(
  path: string,
  form: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  const send = (): Promise<{ status: number; body: unknown }> =>
    new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api' + path);
      xhr.withCredentials = true;
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.round((e.loaded / e.total) * 100));
        }
      };
      xhr.onload = () => {
        let body: unknown = {};
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          /* 非 JSON 响应按空对象处理 */
        }
        resolve({ status: xhr.status, body });
      };
      xhr.onerror = () => reject(new Error('网络错误，上传失败'));
      xhr.send(form);
    });

  return (async () => {
    let { status, body } = await send();
    if (status === 401 && !path.startsWith('/auth/')) {
      const ok = await tryRefresh();
      if (ok) ({ status, body } = await send());
    }
    if (status < 200 || status >= 300) {
      const b = body as { error?: string; code?: string };
      throw new ApiError(b.error ?? `HTTP ${status}`, status, b.code);
    }
    return body as T;
  })();
}
