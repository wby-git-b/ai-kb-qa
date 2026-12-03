import { ConflictError } from '@ai-kb/core';
import { beginSession } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { hashPassword } from '@/lib/password';
import { enforceNamed } from '@/lib/ratelimit';
import { clientIp } from '@/lib/request';
import { parseJsonBody, registerSchema } from '@/lib/validation';

export const POST = withRoute('POST /api/auth/register', async (_meta, req: Request) => {
  assertSameOrigin(req);
  await enforceNamed('auth:register', clientIp(req), 'register');

  const body = await parseJsonBody(req, registerSchema);

  const exists = await prisma.user.findUnique({ where: { email: body.email } });
  if (exists) {
    throw new ConflictError('该邮箱已注册');
  }

  const user = await prisma.user.create({
    data: {
      email: body.email,
      passwordHash: await hashPassword(body.password),
      name: body.name,
    },
  });

  await beginSession({ userId: user.id, email: user.email });
  return jsonOk({ id: user.id, email: user.email, name: user.name }, 201);
});
