import { describe, expect, it } from 'vitest';
import { generateApiKey, hashApiKey, looksLikeApiKey } from '../lib/api-keys';

describe('api-keys', () => {
  it('生成的 key 形如 ak_ 前缀，prefix 与哈希对得上', () => {
    const { key, keyHash, prefix } = generateApiKey();
    expect(key.startsWith('ak_')).toBe(true);
    expect(prefix).toBe(key.slice(0, 7));
    expect(keyHash).toBe(hashApiKey(key));
    // 明文不落库形态：哈希定长 hex，不等于明文
    expect(keyHash).toMatch(/^[0-9a-f]{64}$/);
    expect(keyHash).not.toContain(key);
  });

  it('每次生成都是新 key', () => {
    const a = generateApiKey();
    const b = generateApiKey();
    expect(a.key).not.toBe(b.key);
    expect(a.keyHash).not.toBe(b.keyHash);
  });

  it('looksLikeApiKey 只放行有内容的 ak_ 令牌', () => {
    const { key } = generateApiKey();
    expect(looksLikeApiKey(key)).toBe(true);
    expect(looksLikeApiKey('ak_')).toBe(false);
    expect(looksLikeApiKey('sk-something')).toBe(false);
    expect(looksLikeApiKey('')).toBe(false);
  });
});
