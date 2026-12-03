/**
 * 引用回跳链接的唯一构造点。
 *
 * 全库检索时会话本身没有 knowledgeBaseId，必须用引用自带的库 ID 才能定位原文；
 * 对话页与检索测试台共用这里，避免两条链路各写一套后漂移。
 */

type CitationTarget = {
  chunkId?: string | null;
  documentId?: string | null;
  knowledgeBaseId?: string | null;
};

/**
 * @param kbId 当前上下文绑定的知识库（会话/页面），可为空
 * @param target 引用来源（SourceRef / 检索候选）
 * @returns 原文高亮链接；缺少定位信息时退回知识库列表
 */
export function buildCitationHref(
  kbId: string | null | undefined,
  target: CitationTarget,
): string {
  const resolvedKb = kbId ?? target.knowledgeBaseId ?? null;
  if (!resolvedKb || !target.documentId) return '/kb';

  const params = new URLSearchParams({ doc: target.documentId });
  // 分块 ID 缺失时仍可打开文档，只是不定位高亮
  if (target.chunkId) params.set('chunk', target.chunkId);
  return `/kb/${resolvedKb}?${params.toString()}`;
}
