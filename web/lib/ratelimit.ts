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
 * INCR+EXPIRE 原子执行（Lua）：两步之间进程崩溃也不会留下永不过期的 key，
 * 否则用户会被永久限流 / 并发额度被永久占用。
 */
const INCR_WITH_TTL = `
local c = redis.call('INCR', KEYS[1])
if c == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return c
`;

/**
 * 固定窗口限流（Redis INCR + EXPIRE，Lua 原子）。
 * Redis 不可用时 fail-open：返回 0，不阻塞业务。
 */
async function hit(key: string, rule: RateRule): Promise<number> {
  try {
    return (await redis.eval(INCR_WITH_TTL, 1, key, String(rule.windowSeconds))) as number;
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
    // TTL 留余量（> maxDuration）：不依赖 TTL 回收额度，释放以 release() 为准
    const count = (await redis.eval(
      INCR_WITH_TTL,
      1,
      key,
      String(rule.windowSeconds + 60),
    )) as number;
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
