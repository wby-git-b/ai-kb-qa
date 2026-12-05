import { UnauthorizedError } from '@ai-kb/core';
import { beginSession } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { verifyPassword } from '@/lib/password';
import { enforceNamed } from '@/lib/ratelimit';
import { clientIp } from '@/lib/request';
import { loginSchema, parseJsonBody } from '@/lib/validation';

export const POST = withRoute('POST /api/auth/login', async (_meta, req: Request) => {
  assertSameOrigin(req);
  // IP 桶仅在可信代理后启用（可伪造的 XFF 不作限流依据，防换头绕过）；
  // 直连部署靠下方按账号维度的限流兜底
  const ip = clientIp(req);
  if (ip !== 'direct') await enforceNamed('auth:login', ip, 'login');

  const body = await parseJsonBody(req, loginSchema);
  // 按账号维度限流防定向撞库（不可伪造）
  await enforceNamed('auth:login', body.email.trim().toLowerCase(), 'login');

  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    throw new UnauthorizedError('邮箱或密码错误');
  }

  await beginSession({ userId: user.id, email: user.email });
  return jsonOk({ id: user.id, email: user.email, name: user.name });
});
