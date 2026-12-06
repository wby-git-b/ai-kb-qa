/**
 * next/headers 的 cookies() 测试替身：进程内 cookie jar。
 * route handler 在测试里被直接调用，不经过真实 HTTP 层，
 * 用 jar 模拟浏览器 cookie 的存取（登录/刷新/登出写入的 cookie 在此累积）。
 */

type CookieRecord = { name: string; value: string };

const jar = new Map<string, string>();

export const cookieJar = {
  clear(): void {
    jar.clear();
  },
  set(name: string, value: string): void {
    jar.set(name, value);
  },
  get(name: string): string | undefined {
    return jar.get(name);
  },
  /** 当前 jar 内容（断言用） */
  snapshot(): Record<string, string> {
    return Object.fromEntries(jar);
  },
};

function normalizeSetArgs(
  nameOrOptions: string | { name: string; value: string },
  maybeValue?: string,
): CookieRecord {
  if (typeof nameOrOptions === 'string') {
    return { name: nameOrOptions, value: String(maybeValue ?? '') };
  }
  return { name: nameOrOptions.name, value: nameOrOptions.value };
}

export async function cookies() {
  return {
    get(name: string): CookieRecord | undefined {
      const value = jar.get(name);
      return value === undefined ? undefined : { name, value };
    },
    getAll(): CookieRecord[] {
      return [...jar].map(([name, value]) => ({ name, value }));
    },
    has(name: string): boolean {
      return jar.has(name);
    },
    set(nameOrOptions: string | { name: string; value: string }, maybeValue?: string): void {
      const { name, value } = normalizeSetArgs(nameOrOptions, maybeValue);
      jar.set(name, value);
    },
    delete(nameOrOptions: string | { name: string }): void {
      jar.delete(typeof nameOrOptions === 'string' ? nameOrOptions : nameOrOptions.name);
    },
  };
}

/** 请求头 jar：call() 会把 Request 的头同步进来，headers() 回显（Bearer 鉴权测试用） */
const hdrs = new Map<string, string>();

export const requestHeaders = {
  clear(): void {
    hdrs.clear();
  },
  set(name: string, value: string): void {
    hdrs.set(name.toLowerCase(), value);
  },
};

export async function headers(): Promise<Headers> {
  return new Headers(Object.fromEntries(hdrs));
}
