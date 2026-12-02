import {
  CanActivate,
  ExecutionContext,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { RedisService } from '../../redis/redis.service';
import {
  RATE_LIMIT_KEY,
  RateLimitOptions,
} from '../decorators/rate-limit.decorator';

/**
 * 基于 Redis 固定窗口的限流守卫，配合 @RateLimit() 使用。
 * Redis 不可用时放行（fail-open），不阻塞业务。
 */
@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly redis: RedisService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const options = this.reflector.getAllAndOverride<RateLimitOptions>(
      RATE_LIMIT_KEY,
      [context.getHandler(), context.getClass()],
    );
    if (!options) {
      return true;
    }

    const request = context.switchToHttp().getRequest<Request>();
    const identity =
      (request as Request & { user?: { userId: string } }).user?.userId ??
      request.ip ??
      'anonymous';
    const routeKey = `${request.method}:${(request.route as { path?: string } | undefined)?.path ?? request.path}`;
    const windowKey = `rl:${routeKey}:${identity}:${Math.floor(Date.now() / (options.windowSeconds * 1000))}`;

    const count = await this.redis.hit(windowKey, options.windowSeconds);
    if (count > options.limit) {
      throw new HttpException(
        '请求过于频繁，请稍后再试',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    return true;
  }
}
