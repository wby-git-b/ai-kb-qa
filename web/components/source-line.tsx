'use client';

import { buildCitationHref, groupSourcesByDoc } from '@/lib/citation';
import type { SourceRef } from '@/lib/types';

/**
 * 引用来源行：按文档去重聚合（同文档多分块合并 + 计数），
 * 每个编号角标可点击跳原文高亮，与正文【n】同链路。
 */
export function SourceLine({
  sources,
  kbId,
}: {
  sources: SourceRef[];
  kbId: string | null;
}) {
  if (sources.length === 0) return null;

  return (
    <span className="source-line">
      引用来源：
      {groupSourcesByDoc(sources).map((g) => (
        <span key={`${g.filename}-${g.refs[0].n}`} className="source-doc">
          <a
            href={buildCitationHref(kbId, g.refs[0].src)}
            target="_blank"
            title={`跳转原文：${g.refs[0].src.snippet}`}
          >
            《{g.filename}》
          </a>
          {g.refs.map(({ n, src }) => (
            <a
              key={n}
              className="cite"
              href={buildCitationHref(kbId, src)}
              target="_blank"
              title={`《${src.filename}》${src.snippet}`}
            >
              {n}
            </a>
          ))}
          {g.refs.length > 1 && <span className="source-count">×{g.refs.length}</span>}
        </span>
      ))}
    </span>
  );
}
