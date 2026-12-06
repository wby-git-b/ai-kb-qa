import { BadRequestError } from '@ai-kb/core';
import { requireKbAccess, requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ id: string }> };

/**
 * 知识库动态（全员可见，协作透明）：最近在前，游标翻页。
 * `?limit=20&before=<ISO 时间>` 取更早的记录。
 */
export const GET = withRoute(
  'GET /api/kb/:id/activities',
  async (_meta, req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;
    await requireKbAccess(user.userId, id, 'viewer');

    const url = new URL(req.url);
    const limitRaw = url.searchParams.get('limit');
    const limit = limitRaw === null ? 20 : Number(limitRaw);
    if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
      throw new BadRequestError('limit 必须是 1-50 之间的整数', 'param_invalid');
    }
    const beforeRaw = url.searchParams.get('before');
    let before: Date | undefined;
    if (beforeRaw !== null) {
      before = new Date(beforeRaw);
      if (Number.isNaN(before.getTime())) {
        throw new BadRequestError('before 必须是合法时间', 'param_invalid');
      }
    }

    const activities = await prisma.activity.findMany({
      where: { knowledgeBaseId: id, ...(before ? { createdAt: { lt: before } } : {}) },
      orderBy: { createdAt: 'desc' },
      take: limit,
      include: { actor: { select: { name: true, email: true } } },
    });

    return jsonOk({
      activities: activities.map(({ actor, ...a }) => ({ ...a, actor })),
      // 满页才有下一页；游标用最后一条的时间
      nextCursor:
        activities.length === limit ? activities[activities.length - 1].createdAt.toISOString() : null,
    });
  },
);
