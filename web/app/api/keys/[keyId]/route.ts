import { NotFoundError } from '@ai-kb/core';
import { requireSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';

export const dynamic = 'force-dynamic';

type Params = { params: Promise<{ keyId: string }> };

/** 撤销 API Key（软删，置 revokedAt）：只影响自己的 key */
export const DELETE = withRoute(
  'DELETE /api/keys/:keyId',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const user = await requireSessionUser();
    const { keyId } = await params;

    const { count } = await prisma.apiKey.updateMany({
      where: { id: keyId, userId: user.userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (count === 0) {
      throw new NotFoundError('API Key 不存在或已撤销');
    }
    return jsonOk({ ok: true });
  },
);
