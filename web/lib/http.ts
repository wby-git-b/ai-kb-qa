import { randomUUID } from 'node:crypto';
import { NextResponse } from 'next/server';
import { AppError, toPublicError } from '@ai-kb/core';
import { incCounter, observeHistogram } from './metrics';

export interface RequestMeta {
  requestId: string;
  route: string;
}

function newRequestId(): string {
  return randomUUID().slice(0, 8);
}

/** 结构化日志：一行一个 JSON，便于采集 */
export function logEvent(
  level: 'info' | 'warn' | 'error',
  event: string,
  fields: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    ts: new Date().toISOString(),
    level,
    event,
    ...fields,
  });
  if (level === 'error') console.error(line);
  else if (level === 'warn') console.warn(line);
  else console.log(line);
}

/**
 * 统一错误响应：AppError 按其状态码与错误码返回；
 * 其余异常一律 500 + 通用文案，原始 message 只进日志（防泄露 SQL / 上游报错）。
 */
export function errorResponse(
  err: unknown,
  meta: RequestMeta,
  headers?: Record<string, string>,
): NextResponse {
  const { status, body } = toPublicError(err);

  if (status >= 500) {
    logEvent('error', 'request_failed', {
      requestId: meta.requestId,
      route: meta.route,
      status,
      message: err instanceof Error ? err.message : String(err),
      stack: err instanceof Error ? err.stack : undefined,
    });
  } else if (!(err instanceof AppError)) {
    logEvent('warn', 'request_rejected', {
      requestId: meta.requestId,
      route: meta.route,
      status,
      message: err instanceof Error ? err.message : String(err),
    });
  }

  return NextResponse.json(body, { status, headers });
}

export function jsonOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json(data, { status });
}

export type RouteHandler<A extends unknown[]> = (...args: A) => Promise<Response>;

/**
 * 路由装饰器：注入 requestId、统一异常处理、记录耗时。
 * 用法：export const GET = withRoute('GET /api/kb', async (req) => { ... });
 */
export function withRoute<A extends unknown[]>(
  label: string,
  handler: (meta: RequestMeta, ...args: A) => Promise<Response>,
): RouteHandler<A> {
  return async (...args: A): Promise<Response> => {
    const request = args[0] instanceof Request ? args[0] : undefined;
    const meta: RequestMeta = {
      requestId: request?.headers.get('x-request-id') ?? newRequestId(),
      route: label,
    };
    const started = Date.now();
    const record = (status: number, ms: number) => {
      // route 用声明的 label，标签基数有界
      incCounter('http_requests_total', { route: label, status: String(status) }, 1, 'HTTP 请求总数');
      observeHistogram('http_request_duration_ms', ms, { route: label }, undefined, 'HTTP 请求耗时');
    };
    try {
      const res = await handler(meta, ...args);
      res.headers.set('x-request-id', meta.requestId);
      const ms = Date.now() - started;
      record(res.status, ms);
      logEvent('info', 'request_done', {
        requestId: meta.requestId,
        route: label,
        status: res.status,
        ms,
      });
      return res;
    } catch (err) {
      const res = errorResponse(err, meta);
      res.headers.set('x-request-id', meta.requestId);
      const ms = Date.now() - started;
      record(res.status, ms);
      return res;
    }
  };
}

/**
 * 同源校验（CSRF 兜底）：带 Origin 且与当前 Host 不一致的写请求直接拒绝。
 * SameSite=Lax 已拦截大部分跨站场景，这里防的是同站不同源的边界情况。
 */
export function assertSameOrigin(req: Request): void {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return;
  const origin = req.headers.get('origin');
  if (!origin) return;

  const host = req.headers.get('host');
  if (!host) return;

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new AppError(403, 'bad_origin', '请求来源不合法');
  }
  if (originHost !== host) {
    throw new AppError(403, 'bad_origin', '请求来源不合法');
  }
}
