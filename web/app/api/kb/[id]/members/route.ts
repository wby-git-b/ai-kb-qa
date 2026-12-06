import { ConflictError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { inviteExpiry, invitePath, newInviteToken } from '@/lib/invites';
import { addMemberSchema, parseJsonBody } from '@/lib/validation';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * 成员列表（所有者 + 全部成员）。任何可访问者可见（协作透明），
 * 返回带邮箱/昵称便于 UI 展示。
 */
export const GET = withRoute(
  'GET /api/kb/:id/members',
  async (_meta, _req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;
    const { kb } = await requireKbAccess(user.userId, id, 'viewer');

    const owner = await prisma.user.findUnique({
      where: { id: kb.ownerId },
      select: { id: true, email: true, name: true },
    });
    const members = await prisma.kbMember.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'asc' },
      include: { user: { select: { id: true, email: true, name: true } } },
    });

    return jsonOk({
      // 当前登录者账号 id：前端据此渲染"退出共享"按钮（自退 API 早已支持）
      myUserId: user.userId,
      owner: owner ? { ...owner, role: 'owner' } : null,
      members: members.map((m) => ({
        // id 是成员记录 id（改角色/移除用），user 信息展开在前；
        // userId 是账号 id——前端据此识别"自己那一行"渲染退出按钮
        ...m.user,
        id: m.id,
        userId: m.userId,
        role: m.role,
        createdAt: m.createdAt,
      })),
    });
  },
);

/**
 * 邀请成员（仅所有者），按邮箱：
 * - 已注册用户 → 直接加为成员（viewer/editor），重复添加 409
 * - 未注册邮箱 → 生成待接受邀请（token 链接，7 天有效）；重复邀请 = 换新 token 旧链接作废
 */
export const POST = withRoute(
  'POST /api/kb/:id/members',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireUser();
    const { id } = await params;
    const { kb } = await requireKbAccess(user.userId, id, 'owner');

    const body = await parseJsonBody(req, addMemberSchema);

    const target = await prisma.user.findUnique({ where: { email: body.email } });
    if (!target) {
      // 未注册也能邀请：生成（或刷新）邀请链接，对方注册/登录后自助加入
      const invitation = await prisma.invitation.upsert({
        where: { knowledgeBaseId_email: { knowledgeBaseId: id, email: body.email } },
        create: {
          knowledgeBaseId: id,
          email: body.email,
          role: body.role,
          invitedById: user.userId,
          token: newInviteToken(),
          expiresAt: inviteExpiry(),
        },
        // 复邀：换新 token + 重置有效期，旧链接立即作废
        update: { role: body.role, token: newInviteToken(), expiresAt: inviteExpiry(), invitedById: user.userId },
      });
      await logActivity({
        knowledgeBaseId: id,
        actorId: user.userId,
        kind: 'member_invited',
        target: invitation.email,
        detail: invitation.role,
      });
      return jsonOk(
        {
          type: 'invitation',
          id: invitation.id,
          email: invitation.email,
          role: invitation.role,
          token: invitation.token,
          invitePath: invitePath(invitation.token),
          expiresAt: invitation.expiresAt,
        },
        201,
      );
    }
    if (target.id === kb.ownerId) {
      throw new ConflictError('该用户已是知识库所有者');
    }

    const exists = await prisma.kbMember.findUnique({
      where: { knowledgeBaseId_userId: { knowledgeBaseId: id, userId: target.id } },
    });
    if (exists) {
      throw new ConflictError('该用户已是成员，如需调整请修改角色');
    }

    const member = await prisma.kbMember.create({
      data: { knowledgeBaseId: id, userId: target.id, role: body.role },
    });
    // 直接加成功后清掉该邮箱的遗留邀请，避免待接受列表里挂着已生效的人
    await prisma.invitation.deleteMany({
      where: { knowledgeBaseId: id, email: body.email },
    });
    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: 'member_added',
      target: target.email,
      detail: body.role,
    });
    return jsonOk(
      {
        type: 'member',
        id: member.id,
        role: member.role,
        email: target.email,
        name: target.name,
      },
      201,
    );
  },
);
