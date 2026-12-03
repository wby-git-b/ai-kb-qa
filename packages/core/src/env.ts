/**
 * 服务端配置校验（fail-fast，零依赖）。
 * 生产环境缺少/弱化关键密钥时直接拒绝启动，
 * 避免"悄悄用 dev 默认值"导致 token 可被伪造。
 */

export interface ServerEnv {
  NODE_ENV: 'development' | 'test' | 'production';
  DATABASE_URL: string;
  REDIS_URL: string;
  AUTH_SECRET: string;
  ACCESS_TTL_SECONDS: number;
  REFRESH_TTL_DAYS: number;
  OPENAI_API_KEY?: string;
  OPENAI_BASE_URL: string;
  LLM_MODEL: string;
  EMBEDDING_PROVIDER?: 'mock' | 'openai';
  EMBEDDING_MODEL: string;
  EMBEDDING_DIM: number;
  RAG_TOP_K: number;
  RAG_MIN_SCORE: number;
  CHUNK_SIZE: number;
  CHUNK_OVERLAP: number;
  MAX_UPLOAD_BYTES: number;
  FETCH_MAX_BYTES: number;
}

export class EnvValidationError extends Error {
  constructor(readonly issues: string[]) {
    super(`配置校验失败：\n- ${issues.join('\n- ')}`);
    this.name = 'EnvValidationError';
  }
}

export type RawEnv = Record<string, string | undefined>;

const NODE_ENVS = ['development', 'test', 'production'] as const;
const EMBEDDING_PROVIDERS = ['mock', 'openai'] as const;

class Reader {
  readonly issues: string[] = [];

  constructor(private readonly source: RawEnv) {}

  private fail(key: string, message: string): void {
    this.issues.push(`${key}: ${message}`);
  }

  str(key: string, fallback?: string, minLength = 1): string {
    const raw = this.source[key];
    if (raw === undefined || raw.trim() === '') {
      if (fallback !== undefined) return fallback;
      this.fail(key, '必填');
      return '';
    }
    if (raw.length < minLength) {
      this.fail(key, `至少 ${minLength} 个字符`);
    }
    return raw;
  }

  optional(key: string): string | undefined {
    const raw = this.source[key];
    return raw === undefined || raw.trim() === '' ? undefined : raw;
  }

  int(key: string, fallback: number, options: { min?: number; max?: number } = {}): number {
    const raw = this.source[key];
    if (raw === undefined || raw.trim() === '') return fallback;

    const value = Number(raw);
    if (!Number.isInteger(value)) {
      this.fail(key, `必须是整数，实际为 "${raw}"`);
      return fallback;
    }
    if (options.min !== undefined && value < options.min) {
      this.fail(key, `不能小于 ${options.min}`);
    }
    if (options.max !== undefined && value > options.max) {
      this.fail(key, `不能大于 ${options.max}`);
    }
    return value;
  }

  float(
    key: string,
    fallback: number,
    options: { min?: number; max?: number } = {},
  ): number {
    const raw = this.source[key];
    if (raw === undefined || raw.trim() === '') return fallback;

    const value = Number(raw);
    if (!Number.isFinite(value)) {
      this.fail(key, `必须是数字，实际为 "${raw}"`);
      return fallback;
    }
    if (options.min !== undefined && value < options.min) {
      this.fail(key, `不能小于 ${options.min}`);
    }
    if (options.max !== undefined && value > options.max) {
      this.fail(key, `不能大于 ${options.max}`);
    }
    return value;
  }

  oneOf<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
    const raw = this.source[key];
    if (raw === undefined || raw.trim() === '') return fallback;
    if (!(allowed as readonly string[]).includes(raw)) {
      this.fail(key, `必须是 ${allowed.join(' / ')} 之一`);
      return fallback;
    }
    return raw as T;
  }

  optionalOneOf<T extends string>(key: string, allowed: readonly T[]): T | undefined {
    const raw = this.optional(key);
    if (raw === undefined) return undefined;
    if (!(allowed as readonly string[]).includes(raw)) {
      this.fail(key, `必须是 ${allowed.join(' / ')} 之一`);
      return undefined;
    }
    return raw as T;
  }

  url(key: string, fallback: string): string {
    const raw = this.str(key, fallback);
    try {
      new URL(raw);
      return raw;
    } catch {
      this.fail(key, '必须是合法 URL');
      return fallback;
    }
  }
}

/** 校验并返回强类型配置；失败抛出聚合了全部问题的 EnvValidationError。 */
export function parseServerEnv(source: RawEnv): ServerEnv {
  const r = new Reader(source);

  const env: ServerEnv = {
    NODE_ENV: r.oneOf('NODE_ENV', NODE_ENVS, 'development'),
    DATABASE_URL: r.str('DATABASE_URL'),
    REDIS_URL: r.str('REDIS_URL', 'redis://localhost:6379'),
    AUTH_SECRET: r.str('AUTH_SECRET', undefined, 32),
    ACCESS_TTL_SECONDS: r.int('ACCESS_TTL_SECONDS', 15 * 60, {
      min: 60,
      max: 7 * 24 * 3600,
    }),
    REFRESH_TTL_DAYS: r.int('REFRESH_TTL_DAYS', 7, { min: 1, max: 90 }),
    OPENAI_API_KEY: r.optional('OPENAI_API_KEY'),
    OPENAI_BASE_URL: r.url('OPENAI_BASE_URL', 'https://api.openai.com/v1'),
    LLM_MODEL: r.str('LLM_MODEL', 'gpt-4o-mini'),
    EMBEDDING_PROVIDER: r.optionalOneOf('EMBEDDING_PROVIDER', EMBEDDING_PROVIDERS),
    EMBEDDING_MODEL: r.str('EMBEDDING_MODEL', 'text-embedding-3-small'),
    EMBEDDING_DIM: r.int('EMBEDDING_DIM', 1536, { min: 1 }),
    RAG_TOP_K: r.int('RAG_TOP_K', 4, { min: 1, max: 50 }),
    RAG_MIN_SCORE: r.float('RAG_MIN_SCORE', 0, { min: -1, max: 1 }),
    CHUNK_SIZE: r.int('CHUNK_SIZE', 1000, { min: 100, max: 8000 }),
    CHUNK_OVERLAP: r.int('CHUNK_OVERLAP', 200, { min: 0 }),
    MAX_UPLOAD_BYTES: r.int('MAX_UPLOAD_BYTES', 2 * 1024 * 1024, { min: 1 }),
    FETCH_MAX_BYTES: r.int('FETCH_MAX_BYTES', 5 * 1024 * 1024, { min: 1 }),
  };

  // 跨字段校验
  if (env.CHUNK_OVERLAP >= env.CHUNK_SIZE) {
    r.issues.push('CHUNK_OVERLAP: 必须小于 CHUNK_SIZE');
  }
  if (env.EMBEDDING_DIM !== 1536) {
    r.issues.push('EMBEDDING_DIM: 必须为 1536（与 schema 中 vector(1536) 一致）');
  }
  if (env.NODE_ENV === 'production' && env.AUTH_SECRET.includes('change-me')) {
    r.issues.push('AUTH_SECRET: 生产环境不能使用示例默认值');
  }
  if (env.EMBEDDING_PROVIDER === 'openai' && !env.OPENAI_API_KEY) {
    r.issues.push('OPENAI_API_KEY: 选择 openai 向量时必须配置该 Key');
  }

  if (r.issues.length > 0) {
    throw new EnvValidationError(r.issues);
  }
  return env;
}
