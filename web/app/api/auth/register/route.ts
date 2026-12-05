import { ConflictError } from '@ai-kb/core';
import { Prisma } from '@prisma/client';
import { beginSession } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { hashPassword } from '@/lib/password';
import { enforceNamed } from '@/lib/ratelimit';
import { clientIp } from '@/lib/request';
import { parseJsonBody, registerSchema } from '@/lib/validation';

export const POST = withRoute('POST /api/auth/register', async (_meta, req: Request) => {
  assertSameOrigin(req);
  // IP 桶仅在可信代理后启用（XFF 可伪造，直连部署时不做全局共享桶以免误伤）
  const ip = clientIp(req);
  if (ip !== 'direct') await enforceNamed('auth:register', ip, 'register');

  const body = await parseJsonBody(req, registerSchema);

  const exists = await prisma.user.findUnique({ where: { email: body.email } });
  if (exists) {
    throw new ConflictError('该邮箱已注册');
  }

  let user;
  try {
    user = await prisma.user.create({
      data: {
        email: body.email,
        passwordHash: await hashPassword(body.password),
        name: body.name,
      },
    });
  } catch (err) {
    // 并发同邮箱注册：唯一约束冲突按 409 处理，不落 500
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new ConflictError('该邮箱已注册');
    }
    throw err;
  }

  await beginSession({ userId: user.id, email: user.email });
  return jsonOk({ id: user.id, email: user.email, name: user.name }, 201);
});
