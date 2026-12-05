import { ConflictError, NotFoundError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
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
 * 邀请成员（仅所有者）：按邮箱添加已注册用户，初始角色 viewer/editor。
 * 目标用户不存在按 400（该邮箱未注册），重复添加 409。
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
      throw new NotFoundError('该邮箱未注册');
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
    return jsonOk(
      { id: member.id, role: member.role, email: target.email, name: target.name },
      201,
    );
  },
);
