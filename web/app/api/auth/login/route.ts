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
  // 按 IP 限流防撞库；账号不存在与密码错误统一文案，避免枚举
  await enforceNamed('auth:login', clientIp(req), 'login');

  const body = await parseJsonBody(req, loginSchema);

  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    throw new UnauthorizedError('邮箱或密码错误');
  }

  await beginSession({ userId: user.id, email: user.email });
  return jsonOk({ id: user.id, email: user.email, name: user.name });
});
