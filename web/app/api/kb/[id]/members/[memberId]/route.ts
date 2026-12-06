import { NotFoundError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { ROLE_LABEL } from '@/lib/labels';
import { parseJsonBody, updateMemberSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; memberId: string }> };

/** 调整成员角色（仅所有者） */
export const PATCH = withRoute(
  'PATCH /api/kb/:id/members/:memberId',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id, memberId } = await params;
    await requireKbAccess(user.userId, id, 'owner');

    const body = await parseJsonBody(req, updateMemberSchema);

    const member = await prisma.kbMember.findFirst({
      where: { id: memberId, knowledgeBaseId: id },
      include: { user: { select: { email: true } } },
    });
    if (!member) throw new NotFoundError('成员不存在');

    const updated = await prisma.kbMember.update({
      where: { id: memberId },
      data: { role: body.role },
    });
    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: 'member_role_changed',
      target: member.user.email,
      detail: `${ROLE_LABEL[member.role]} → ${ROLE_LABEL[updated.role]}`,
    });
    return jsonOk({ id: updated.id, role: updated.role });
  },
);

/**
 * 移除成员：所有者可移除任何人；成员可移除自己（退出共享）。
 */
export const DELETE = withRoute(
  'DELETE /api/kb/:id/members/:memberId',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id, memberId } = await params;
    const { role } = await requireKbAccess(user.userId, id, 'viewer');

    const member = await prisma.kbMember.findFirst({
      where: { id: memberId, knowledgeBaseId: id },
      include: { user: { select: { email: true } } },
    });
    if (!member) throw new NotFoundError('成员不存在');
    if (role !== 'owner' && member.userId !== user.userId) {
      throw new NotFoundError('成员不存在');
    }

    await prisma.kbMember.delete({ where: { id: memberId } });
    // 自己退出 vs 被 owner 移除：语义分开留痕
    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: member.userId === user.userId ? 'member_left' : 'member_removed',
      target: member.user.email,
    });
    return jsonOk({ ok: true });
  },
);
