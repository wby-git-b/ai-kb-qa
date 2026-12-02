import {
  CallHandler,
  ExecutionContext,
  Injectable,
  Logger,
  NestInterceptor,
} from '@nestjs/common';
import { Request } from 'express';
import { Observable } from 'rxjs';
import { tap } from 'rxjs/operators';

/** 请求日志：方法 路径 userId 耗时 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const started = Date.now();
    const request = context.switchToHttp().getRequest<Request>();
    const user = (request as Request & { user?: { userId: string } }).user;

    return next.handle().pipe(
      tap({
        next: () => this.log(request, user?.userId, started),
        error: () => this.log(request, user?.userId, started),
      }),
    );
  }

  private log(request: Request, userId: string | undefined, started: number) {
    this.logger.log(
      `${request.method} ${request.originalUrl} user=${userId ?? '-'} ${Date.now() - started}ms`,
    );
  }
}
