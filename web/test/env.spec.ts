import { describe, expect, it } from 'vitest';
import { EnvValidationError, parseServerEnv } from '@ai-kb/core';

const base = {
  DATABASE_URL: 'postgresql://u:p@localhost:5432/db',
  AUTH_SECRET: 'x'.repeat(32),
  EMBEDDING_DIM: '1536',
};

describe('parseServerEnv', () => {
  it('合法配置返回强类型对象并应用默认值', () => {
    const env = parseServerEnv(base);
    expect(env.NODE_ENV).toBe('development');
    expect(env.ACCESS_TTL_SECONDS).toBe(900);
    expect(env.REFRESH_TTL_DAYS).toBe(7);
    expect(env.RAG_TOP_K).toBe(4);
    expect(env.CHUNK_SIZE).toBe(1000);
  });

  it('缺少 AUTH_SECRET 直接失败（不再回退到 dev 默认值）', () => {
    expect(() => parseServerEnv({ ...base, AUTH_SECRET: undefined })).toThrow(
      EnvValidationError,
    );
  });

  it('AUTH_SECRET 过短直接失败', () => {
    expect(() => parseServerEnv({ ...base, AUTH_SECRET: 'short' })).toThrow(
      /AUTH_SECRET/,
    );
  });

  it('生产环境禁止使用示例密钥', () => {
    expect(() =>
      parseServerEnv({
        ...base,
        NODE_ENV: 'production',
        AUTH_SECRET: 'change-me-please-change-me-please-32chars',
      }),
    ).toThrow(/示例默认值/);
  });

  it('CHUNK_OVERLAP 必须小于 CHUNK_SIZE', () => {
    expect(() =>
      parseServerEnv({ ...base, CHUNK_SIZE: '500', CHUNK_OVERLAP: '500' }),
    ).toThrow(/CHUNK_OVERLAP/);
  });

  it('EMBEDDING_DIM 必须与 vector(1536) 一致', () => {
    expect(() => parseServerEnv({ ...base, EMBEDDING_DIM: '768' })).toThrow(
      /1536/,
    );
  });

  it('一次报告多个问题', () => {
    try {
      parseServerEnv({ EMBEDDING_DIM: '768' });
      expect.unreachable('应当抛错');
    } catch (err) {
      const issues = (err as EnvValidationError).issues;
      expect(issues.length).toBeGreaterThanOrEqual(2);
    }
  });
});
