import { requireKbAccess, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { jsonOk, withRoute } from '@/lib/http';
import { invitePath } from '@/lib/invites';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * 待接受邀请列表（仅所有者）：token 是能力凭证，只给 owner 看/复制。
 * 行还在 = 待接受（接受或撤销都删行）；是否过期由前端按 expiresAt 提示。
 */
export const GET = withRoute(
  'GET /api/kb/:id/invites',
  async (_meta, _req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;
    await requireKbAccess(user.userId, id, 'owner');

    const invitations = await prisma.invitation.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'desc' },
      include: { invitedBy: { select: { name: true, email: true } } },
    });

    return jsonOk({
      invitations: invitations.map((inv) => ({
        id: inv.id,
        email: inv.email,
        role: inv.role,
        token: inv.token,
        invitePath: invitePath(inv.token),
        createdAt: inv.createdAt,
        expiresAt: inv.expiresAt,
        invitedBy: inv.invitedBy,
      })),
    });
  },
);
