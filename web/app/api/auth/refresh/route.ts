import { UnauthorizedError } from '@ai-kb/core';
import { refreshSession } from '@/lib/auth';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

/**
 * 用 refresh cookie 轮换令牌对。
 * 客户端在收到 401 时自动调用一次，成功后重试原请求。
 */
export const POST = withRoute('POST /api/auth/refresh', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const user = await refreshSession();
  if (!user) {
    throw new UnauthorizedError('登录已过期，请重新登录');
  }
  return jsonOk({ ok: true, email: user.email });
});
