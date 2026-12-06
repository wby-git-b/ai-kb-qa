import { BadRequestError, UnauthorizedError } from '@ai-kb/core';
import { cookies } from 'next/headers';
import { REFRESH_COOKIE, requireUser } from '@/lib/auth';
import { hashRefreshToken } from '@/lib/auth/session';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { hashPassword, verifyPassword } from '@/lib/password';
import { normalizePrefs } from '@/lib/prefs';
import { parseJsonBody, updateMeSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

export const GET = withRoute('GET /api/auth/me', async () => {
  const session = await requireUser();
  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) throw new UnauthorizedError('用户不存在');
  return jsonOk({
    id: user.id,
    email: user.email,
    name: user.name,
    prefs: normalizePrefs(user.prefs),
  });
});

/** 更新昵称 / 修改密码（改密码需校验当前密码，并吊销其余全部会话） */
export const PATCH = withRoute('PATCH /api/auth/me', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const session = await requireUser();
  const body = await parseJsonBody(req, updateMeSchema);

  const user = await prisma.user.findUnique({ where: { id: session.userId } });
  if (!user) throw new UnauthorizedError('用户不存在');

  const data: { name?: string | null; passwordHash?: string; prefs?: object } = {};
  if (body.name !== undefined) data.name = body.name || null;
  // 偏好部分更新：与库里已有的合并，不整包覆盖丢字段
  if (body.prefs !== undefined) {
    data.prefs = { ...normalizePrefs(user.prefs), ...body.prefs };
  }

  if (body.newPassword) {
    const ok = await verifyPassword(body.currentPassword ?? '', user.passwordHash);
    if (!ok) throw new BadRequestError('当前密码不正确', 'param_invalid');
    if (body.newPassword === body.currentPassword) {
      throw new BadRequestError('新密码不能与当前密码相同', 'param_invalid');
    }
    data.passwordHash = await hashPassword(body.newPassword);
  }

  const updated = await prisma.user.update({ where: { id: user.id }, data });

  if (body.newPassword) {
    // 密码泄露改密后必须踢掉已窃取的会话：吊销其余全部 refresh token，仅保留当前会话
    const currentRaw = (await cookies()).get(REFRESH_COOKIE)?.value;
    const currentHash = currentRaw ? hashRefreshToken(currentRaw) : null;
    await prisma.refreshToken.updateMany({
      where: {
        userId: user.id,
        revokedAt: null,
        ...(currentHash ? { NOT: { tokenHash: currentHash } } : {}),
      },
      data: { revokedAt: new Date() },
    });
  }

  return jsonOk({
    id: updated.id,
    email: updated.email,
    name: updated.name,
    prefs: normalizePrefs(updated.prefs),
  });
});
