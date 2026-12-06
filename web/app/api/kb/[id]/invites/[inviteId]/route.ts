import { NotFoundError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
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

    // 按 knowledgeBaseId 双条件删除：不能越库删别人家的邀请
    const { count } = await prisma.invitation.deleteMany({
      where: { id: inviteId, knowledgeBaseId: id },
    });
    if (count === 0) {
      throw new NotFoundError('邀请不存在或已失效');
    }
    return jsonOk({ ok: true });
  },
);
