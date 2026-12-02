import { SetMetadata } from '@nestjs/common';

export interface RateLimitOptions {
  /** 窗口内允许的最大请求数 */
  limit: number;
  /** 窗口长度（秒） */
  windowSeconds: number;
}

export const RATE_LIMIT_KEY = 'rateLimit';
export const RateLimit = (limit: number, windowSeconds: number) =>
  SetMetadata<keyof any, RateLimitOptions>(RATE_LIMIT_KEY, {
    limit,
    windowSeconds,
  });
