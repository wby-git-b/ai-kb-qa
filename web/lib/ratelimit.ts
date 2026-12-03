import {
  RATE_RULES,
  isLimited,
  rateLimitKey,
  secondsUntilWindowEnd,
  TooManyRequestsError,
  type RateRule,
  type RateRuleName,
} from '@ai-kb/core';
import { redis } from './redis';

/**
 * 固定窗口限流（Redis INCR + EXPIRE）。
 * Redis 不可用时 fail-open：返回 0，不阻塞业务。
 */
async function hit(key: string, rule: RateRule): Promise<number> {
  try {
    const count = await redis.incr(key);
    if (count === 1) {
      await redis.expire(key, rule.windowSeconds);
    }
    return count;
  } catch {
    return 0;
  }
}

export async function enforceRateLimit(
  route: string,
  identity: string,
  rule: RateRule,
): Promise<void> {
  const count = await hit(rateLimitKey(route, identity, rule), rule);
  if (count > 0 && isLimited(count, rule)) {
    throw new TooManyRequestsError(
      '请求过于频繁，请稍后再试',
      secondsUntilWindowEnd(Date.now(), rule.windowSeconds),
    );
  }
}

export async function enforceNamed(
  route: string,
  identity: string,
  name: RateRuleName,
): Promise<void> {
  await enforceRateLimit(route, identity, RATE_RULES[name]);
}

/**
 * 并发闸门：限制同一用户同时进行的耗时任务（如 SSE 问答）。
 * 返回 release()，必须在 finally 中调用；Redis 不可用时退化为不限制。
 */
export async function acquireConcurrent(
  route: string,
  identity: string,
  rule: RateRule,
): Promise<() => Promise<void>> {
  const key = `conc:${route}:${identity}`;
  let acquired = false;
  try {
    const count = await redis.incr(key);
    if (count === 1) await redis.expire(key, rule.windowSeconds);
    if (count > rule.limit) {
      await redis.decr(key).catch(() => undefined);
      throw new TooManyRequestsError('已有问答正在进行，请稍后再试', 5);
    }
    acquired = true;
  } catch (err) {
    if (err instanceof TooManyRequestsError) throw err;
    // Redis 故障：fail-open
  }

  return async () => {
    if (!acquired) return;
    await redis.decr(key).catch(() => undefined);
  };
}
