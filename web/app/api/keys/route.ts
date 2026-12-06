import { requireSessionUser } from '@/lib/auth';
import { generateApiKey } from '@/lib/api-keys';
import { prisma } from '@/lib/db';
import { assertSameOrigin, jsonOk, withRoute } from '@/lib/http';
import { createApiKeySchema, parseJsonBody } from '@/lib/validation';

export const dynamic = 'force-dynamic';

/**
 * API Key 管理（仅 cookie 会话——禁止 key 生 key）。
 * 列表只回 prefix，明文只在创建响应里出现一次。
 */
export const GET = withRoute('GET /api/keys', async () => {
  const user = await requireSessionUser();
  const keys = await prisma.apiKey.findMany({
    where: { userId: user.userId, revokedAt: null },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, prefix: true, createdAt: true, lastUsedAt: true },
  });
  return jsonOk({ keys });
});

export const POST = withRoute('POST /api/keys', async (_meta, req: Request) => {
  assertSameOrigin(req);
  const user = await requireSessionUser();
  const body = await parseJsonBody(req, createApiKeySchema);

  const { key, keyHash, prefix } = generateApiKey();
  const row = await prisma.apiKey.create({
    data: { userId: user.userId, name: body.name, prefix, keyHash },
    select: { id: true, name: true, prefix: true, createdAt: true },
  });
  // 明文仅此一次返回：刷新/再查列表都拿不回
  return jsonOk({ ...row, key }, 201);
});
