import { BadRequestError, UnauthorizedError } from '@ai-kb/core';
import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { hashPassword, verifyPassword } from '@/lib/password';
import { parseJsonBody, updateMeSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/auth/me', async () => {
  const session = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) throw new UnauthorizedError('用户不存在');
  return jsonOk({ id: user.id, email: user.email, name: user.name });
});

/** 更新昵称 / 修改密码（改密码需校验当前密码，且不吊销现有会话） */
export const PATCH = withRoute('PATCH /api/auth/me', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const session = await requireUser();
  const body = await parseJsonBody(req, updateMeSchema);

  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) throw new UnauthorizedError('用户不存在');

  const data: { name?: string | null; passwordHash?: string } = {};
  if (body.name !== undefined) data.name = body.name || null;

  if (body.newPassword) {
    const ok = await verifyPassword(body.currentPassword ?? '', user.passwordHash);
    if (!ok) throw new BadRequestError('当前密码不正确', 'param_invalid');
    if (body.newPassword === body.currentPassword) {
      throw new BadRequestError('新密码不能与当前密码相同', 'param_invalid');
    }
    data.passwordHash = await hashPassword(body.newPassword);
  }

  const updated = await prisma.user.update({ where: { id: user.id }, data });
  return jsonOk({ id: updated.id, email: updated.email, name: updated.name });
});
