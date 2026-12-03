import { endSession } from '@/lib/auth';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

/** 登出：吊销当前 refresh token 并清除 cookie，服务端立即失效 */
export const POST = withRoute('POST /api/auth/logout', async (_meta, req: Request) => {
  assertSameOrigin(req);
  await endSession();
  return jsonOk({ ok: true });
});
