import { UnauthorizedError } from '@ai-kb/core';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/auth/me', async () => {
  const session = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) throw new UnauthorizedError('用户不存在');
  return jsonOk({ id: user.id, email: user.email, name: user.name });
});
