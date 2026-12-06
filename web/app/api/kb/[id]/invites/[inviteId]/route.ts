import { NotFoundError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string; inviteId: string }> };

/** 撤销邀请（仅所有者）：删行即失效，链接立刻作废 */
export const DELETE = withRoute(
  'DELETE /api/kb/:id/invites/:inviteId',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id, inviteId } = await params;
    await requireKbAccess(user.userId, id, 'owner');

    // 先按库范围取出（拿邮箱留痕），再删除：不能越库删别人家的邀请
    const inv = await prisma.invitation.findFirst({
      where: { id: inviteId, knowledgeBaseId: id },
    });
    if (!inv) {
      throw new NotFoundError('邀请不存在或已失效');
    }
    await prisma.invitation.delete({ where: { id: inv.id } });
    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: 'invite_revoked',
      target: inv.email,
    });
    return jsonOk({ ok: true });
  },
);
