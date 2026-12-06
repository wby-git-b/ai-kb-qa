import { BadRequestError, ForbiddenError, NotFoundError } from '@ai-kb/core';
import { requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ token: string }> };

/**
 * 邀请预览（公开，token 即能力凭证）：落地页登录/注册前先展示
 * 受邀邮箱、知识库与角色。不泄露邮箱是否已注册。
 */
export const GET = withRoute(
  'GET /api/invites/:token',
  async (_meta, _req: Request, { params }: Params) => {
    const { token } = await params;
    const inv = await prisma.invitation.findUnique({
      where: { token },
      include: { knowledgeBase: { select: { name: true } } },
    });
    if (!inv) {
      throw new NotFoundError('邀请链接无效或已被使用');
    }
    const expired = inv.expiresAt.getTime() < Date.now();
    return jsonOk({
      valid: !expired,
      reason: expired ? 'expired' : undefined,
      kbName: inv.knowledgeBase.name,
      email: inv.email,
      role: inv.role,
      expiresAt: inv.expiresAt,
    });
  },
);

/**
 * 接受邀请（需登录，且必须是受邀邮箱本人）：
 * 加成员 + 删邀请行（行在 = 待接受，接受/撤销都删行，天然幂等友好）。
 */
export const POST = withRoute(
  'POST /api/invites/:token',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { token } = await params;

    const inv = await prisma.invitation.findUnique({
      where: { token },
      include: { knowledgeBase: { select: { id: true, name: true, ownerId: true } } },
    });
    if (!inv) {
      throw new NotFoundError('邀请链接无效或已被使用');
    }
    if (inv.expiresAt.getTime() < Date.now()) {
      await prisma.invitation.delete({ where: { id: inv.id } }).catch(() => undefined);
      throw new BadRequestError('邀请链接已过期，请让知识库所有者重新邀请', 'invite_expired');
    }
    // 邀请绑定邮箱：防止链接转发给别人直接入伙
    if (user.email.toLowerCase() !== inv.email.toLowerCase()) {
      throw new ForbiddenError(`该邀请发给 ${inv.email}，请用受邀邮箱登录`);
    }

    // 已是成员/所有者：幂等返回，顺手清掉冗余邀请
    const isOwner = inv.knowledgeBase.ownerId === user.userId;
    const member = await prisma.kbMember.findUnique({
      where: { knowledgeBaseId_userId: { knowledgeBaseId: inv.knowledgeBaseId, userId: user.userId } },
    });
    if (isOwner || member) {
      await prisma.invitation.deleteMany({ where: { id: inv.id } });
      return jsonOk({
        knowledgeBaseId: inv.knowledgeBaseId,
        kbName: inv.knowledgeBase.name,
        role: isOwner ? 'owner' : member!.role,
        alreadyMember: true,
      });
    }

    await prisma.$transaction([
      prisma.kbMember.create({
        data: { knowledgeBaseId: inv.knowledgeBaseId, userId: user.userId, role: inv.role },
      }),
      prisma.invitation.delete({ where: { id: inv.id } }),
    ]);
    await logActivity({
      knowledgeBaseId: inv.knowledgeBaseId,
      actorId: user.userId,
      kind: 'member_joined',
      target: inv.email,
    });

    return jsonOk(
      {
        knowledgeBaseId: inv.knowledgeBaseId,
        kbName: inv.knowledgeBase.name,
        role: inv.role,
        alreadyMember: false,
      },
      201,
    );
  },
);
