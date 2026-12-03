import { requireUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { jsonOk, withRoute } from '@/lib/http';
import { metricsSnapshot } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

/**
 * 产品化用量统计：DB 聚合是持久数据，运行指标来自进程内注册表（重启归零）。
 * 权限：登录用户看自己的数据；文档/分块总量按"本人 + 成员库"口径统计。
 */
export const GET = withRoute('GET /api/stats', async () => {
  const user = await requireUser();

  const [ownedKbs, memberKbs, conversations, messages, docAgg, chunkAgg, recentDocs, topKbs] =
    await Promise.all([
      prisma.knowledgeBase.count({ where: { ownerId: user.userId } }),
      prisma.kbMember.count({ where: { userId: user.userId } }),
      prisma.conversation.count({ where: { userId: user.userId } }),
      prisma.message.count({ where: { conversation: { userId: user.userId } } }),
      prisma.document
        .groupBy({
          by: ['status'],
          where: {
            knowledgeBase: { OR: [{ ownerId: user.userId }, { members: { some: { userId: user.userId } } }] },
          },
          _count: { _all: true },
        })
        .then((rows) =>
          rows.map((r) => ({ status: r.status as string, count: r._count._all })),
        ),
      prisma.chunk.count({
        where: {
          document: {
            knowledgeBase: { OR: [{ ownerId: user.userId }, { members: { some: { userId: user.userId } } }] },
          },
        },
      }),
      prisma.document.count({
        where: {
          createdAt: { gte: new Date(Date.now() - 7 * 24 * 3600 * 1000) },
          knowledgeBase: { OR: [{ ownerId: user.userId }, { members: { some: { userId: user.userId } } }] },
        },
      }),
      prisma.knowledgeBase.findMany({
        where: { OR: [{ ownerId: user.userId }, { members: { some: { userId: user.userId } } }] },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        select: {
          id: true,
          name: true,
          updatedAt: true,
          _count: { select: { documents: true } },
        },
      }),
    ]);

  return jsonOk({
    data: {
      knowledgeBases: { owned: ownedKbs, shared: memberKbs },
      documents: { byStatus: docAgg, total: docAgg.reduce((s, r) => s + r.count, 0), recent7d: recentDocs },
      chunks: { total: chunkAgg },
      conversations: { total: conversations, messages },
      topKbs,
    },
    runtime: metricsSnapshot(),
  });
});
