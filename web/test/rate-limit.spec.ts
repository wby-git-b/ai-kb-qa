import { describe, expect, it } from 'vitest';
import {
  isLimited,
  RATE_RULES,
  rateLimitKey,
  secondsUntilWindowEnd,
  windowBucket,
} from '@ai-kb/core';

describe('windowBucket', () => {
  it('同一窗口内恒定，跨窗口递增', () => {
    const t = 60_000 * 100; // 对齐到窗口起点
    expect(windowBucket(t, 60)).toBe(windowBucket(t + 59_999, 60));
    expect(windowBucket(t + 60_000, 60)).toBe(windowBucket(t, 60) + 1);
  });
});

describe('rateLimitKey', () => {
  it('同路由同身份同窗口生成相同 key', () => {
    const now = 1_700_000_000_000;
    const a = rateLimitKey('chat:ask', 'u1', RATE_RULES.ask, now);
    const b = rateLimitKey('chat:ask', 'u1', RATE_RULES.ask, now + 1000);
    expect(a).toBe(b);
  });

  it('不同身份/路由/窗口相互隔离', () => {
    const now = 1_700_000_000_000;
    const base = rateLimitKey('chat:ask', 'u1', RATE_RULES.ask, now);
    expect(rateLimitKey('chat:ask', 'u2', RATE_RULES.ask, now)).not.toBe(base);
    expect(rateLimitKey('kb:upload', 'u1', RATE_RULES.upload, now)).not.toBe(base);
    expect(rateLimitKey('chat:ask', 'u1', RATE_RULES.ask, now + 60_000)).not.toBe(base);
  });
});

describe('isLimited', () => {
  it('第 limit 次放行，第 limit+1 次拒绝', () => {
    const rule = RATE_RULES.ask;
    expect(isLimited(rule.limit, rule)).toBe(false);
    expect(isLimited(rule.limit + 1, rule)).toBe(true);
  });
});

describe('secondsUntilWindowEnd', () => {
  it('返回 1..windowSeconds 之间的整数', () => {
    for (const offset of [0, 1, 30_000, 59_999]) {
      const s = secondsUntilWindowEnd(1_700_000_000_000 + offset, 60);
      expect(s).toBeGreaterThanOrEqual(1);
      expect(s).toBeLessThanOrEqual(60);
    }
  });
});
