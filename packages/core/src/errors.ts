/**
 * 应用错误基类：携带 HTTP 状态码与稳定的业务错误码。
 * `expose=false` 的错误对外只返回通用文案，细节只进日志。
 */
export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly expose = true,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class BadRequestError extends AppError {
  constructor(message = '请求参数有误', code = 'bad_request', details?: unknown) {
    super(400, code, message, true, details);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = '未登录或登录已过期', code = 'unauthorized') {
    super(401, code, message, true);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = '无权访问', code = 'forbidden') {
    super(403, code, message, true);
  }
}

export class NotFoundError extends AppError {
  constructor(message = '资源不存在', code = 'not_found') {
    super(404, code, message, true);
  }
}

export class ConflictError extends AppError {
  constructor(message = '资源已存在', code = 'conflict') {
    super(409, code, message, true);
  }
}

export class TooManyRequestsError extends AppError {
  constructor(message = '请求过于频繁，请稍后再试', retryAfterSeconds?: number) {
    super(429, 'too_many_requests', message, true, { retryAfterSeconds });
  }
}

export interface PublicErrorBody {
  error: string;
  code: string;
  details?: unknown;
}

export interface PublicError {
  status: number;
  body: PublicErrorBody;
}

/**
 * 把任意异常转成可安全返回给客户端的结构。
 * 非 AppError 一律按 500 处理，且不泄露原始 message（可能含 SQL / 上游报错 / 路径）。
 */
export function toPublicError(err: unknown): PublicError {
  if (err instanceof AppError) {
    return {
      status: err.status,
      body: {
        error: err.expose ? err.message : '服务器内部错误',
        code: err.code,
        ...(err.expose && err.details !== undefined ? { details: err.details } : {}),
      },
    };
  }
  return {
    status: 500,
    body: { error: '服务器内部错误', code: 'internal_error' },
  };
}
