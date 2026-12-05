import type { Prisma } from '@prisma/client';

/**
 * 文档可见范围谓词：owner 或 KB 成员（与 rag/retriever 的 SQL 权限条件一致）。
 * 所有"按知识库读文档"的查询（pi 工具 / MCP 工具等）统一走这里，
 * 防止多租户边界在不同入口漂移——绑定 KB 的会话不代表成员资格仍然有效。
 */
export function documentScopeWhere(
  userId: string,
  knowledgeBaseId?: string,
): Prisma.DocumentWhereInput {
  const accessible = {
    OR: [{ ownerId: userId }, { members: { some: { userId } } }],
  };
  return knowledgeBaseId
    ? { knowledgeBaseId, knowledgeBase: accessible }
    : { knowledgeBase: accessible };
}
