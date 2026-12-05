/**
 * 引用回跳链接的唯一构造点。
 *
 * 全库检索时会话本身没有 knowledgeBaseId，必须用引用自带的库 ID 才能定位原文；
 * 对话页与检索测试台共用这里，避免两条链路各写一套后漂移。
 */

import type { SourceRef } from '@ai-kb/core';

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

export interface SourceDocGroup {
  filename: string;
  /** 1-based 全局引用编号（与正文【n】一致），按出现顺序 */
  refs: Array<{ n: number; src: SourceRef }>;
}

/**
 * 引用来源按文档聚合：同一文档的多个分块合并成一组展示，
 * 每个分块保留自己的编号 n（正文【n】角标仍各自可点）。
 * documentId 缺失时退回按文件名聚合。
 */
export function groupSourcesByDoc(sources: SourceRef[]): SourceDocGroup[] {
  const groups = new Map<string, SourceDocGroup>();
  sources.forEach((src, i) => {
    const key = src.documentId ?? src.filename;
    const g = groups.get(key) ?? { filename: src.filename, refs: [] };
    g.refs.push({ n: i + 1, src });
    groups.set(key, g);
  });
  return [...groups.values()];
}
