export interface RateRule {
  /** 窗口内允许的最大次数 */
  limit: number;
  windowSeconds: number;
}

/** 各接口的限流策略（与 Nest 版的 @RateLimit 语义保持一致） */
export const RATE_RULES = {
  login: { limit: 10, windowSeconds: 60 },
  register: { limit: 5, windowSeconds: 60 },
  upload: { limit: 20, windowSeconds: 60 },
  ask: { limit: 10, windowSeconds: 60 },
  /** 检索测试台：调试性高频查询，限额放宽 */
  retrieve: { limit: 30, windowSeconds: 60 },
  /** SSE 并发闸门：同一用户同时进行的流式问答数 */
  askConcurrent: { limit: 2, windowSeconds: 120 },
} as const satisfies Record<string, RateRule>;

export type RateRuleName = keyof typeof RATE_RULES;

/** 固定窗口的时间片编号（同一窗口内恒定） */
export function windowBucket(nowMs: number, windowSeconds: number): number {
  return Math.floor(nowMs / (windowSeconds * 1000));
}

/**
 * 限流 key：route + 身份 + 窗口片。
 * 身份优先用 userId，匿名时退化为 IP（由调用方决定）。
 */
export function rateLimitKey(
  route: string,
  identity: string,
  rule: RateRule,
  nowMs: number = Date.now(),
): string {
  const bucket = windowBucket(nowMs, rule.windowSeconds);
  return `rl:${route}:${identity}:${bucket}`;
}

/** 计数是否超限（第 limit+1 次开始拒绝） */
export function isLimited(count: number, rule: RateRule): boolean {
  return count > rule.limit;
}

/** 当前窗口剩余秒数，用于 Retry-After */
export function secondsUntilWindowEnd(
  nowMs: number,
  windowSeconds: number,
): number {
  const windowMs = windowSeconds * 1000;
  return Math.max(1, Math.ceil((windowMs - (nowMs % windowMs)) / 1000));
}
