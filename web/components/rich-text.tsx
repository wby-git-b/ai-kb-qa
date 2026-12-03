'use client';

import { memo, type ReactNode } from 'react';
import type { SourceRef } from '@/lib/types';

/** 引用角标：只显示编号（文件名放 tooltip），点击跳原文高亮 */
function renderCite(n: string, sources: SourceRef[], kbId: string | null, key: string) {
  const src = sources[Number(n) - 1];
  if (!src) return <span key={key}>【{n}】</span>;
  const href =
    kbId && src.documentId
      ? `/kb/${kbId}?doc=${src.documentId}&chunk=${src.chunkId}`
      : '/kb';
  return (
    <a
      key={key}
      className="cite"
      href={href}
      target="_blank"
      title={`《${src.filename}》${src.snippet}`}
    >
      {n}
    </a>
  );
}

/** 行内渲染：粗体 / 行内代码 / 【n】引用角标 */
function renderInline(
  text: string,
  sources: SourceRef[],
  kbId: string | null,
  keyBase: string,
): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|【\d+】)/g);
  return parts.map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (!part) return null;
    if (part.length > 4 && part.startsWith('**') && part.endsWith('**')) {
      return <strong key={key}>{renderInline(part.slice(2, -2), sources, kbId, key)}</strong>;
    }
    if (part.length > 2 && part.startsWith('`') && part.endsWith('`')) {
      return <code key={key}>{part.slice(1, -1)}</code>;
    }
    const cite = /^【(\d+)】$/.exec(part);
    if (cite) return renderCite(cite[1], sources, kbId, key);
    return part;
  });
}

/**
 * 助手消息渲染：轻量 Markdown（标题/列表/段落/粗体/行内代码）+ 引用角标。
 * 模型输出是 Markdown，直接 pre-wrap 展示会露出 ** 等原始符号。
 * memo：流式过程中只有最后一条消息会变，其余消息跳过重渲染。
 */
function RichTextImpl({
  text,
  sources,
  kbId,
}: {
  text: string;
  sources: SourceRef[];
  kbId: string | null;
}) {
  const out: ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  let seq = 0;

  const flushPara = () => {
    if (!para.length) return;
    out.push(
      <p key={`p-${seq++}`} className="md-p">
        {renderInline(para.join(' '), sources, kbId, `p${seq}`)}
      </p>,
    );
    para = [];
  };
  const flushList = () => {
    if (!list) return;
    const items = list.items.map((item, i) => (
      <li key={`li-${seq}-${i}`}>{renderInline(item, sources, kbId, `li${seq}-${i}`)}</li>
    ));
    out.push(
      list.ordered ? (
        <ol key={`l-${seq++}`} className="md-list">
          {items}
        </ol>
      ) : (
        <ul key={`l-${seq++}`} className="md-list">
          {items}
        </ul>
      ),
    );
    list = null;
  };
  const flushAll = () => {
    flushPara();
    flushList();
  };

  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) {
      flushAll();
      continue;
    }

    // 标题：# 开头，或整行 **标题**（模型常用）
    const heading = /^(#{1,4})\s+(.+)$/.exec(trimmed);
    const boldHeading = /^\*\*([^*]+)\*\*$/.exec(trimmed);
    if (heading || boldHeading) {
      flushAll();
      const content = heading ? heading[2] : boldHeading![1];
      out.push(
        <p key={`h-${seq++}`} className="md-h">
          {renderInline(content, sources, kbId, `h${seq}`)}
        </p>,
      );
      continue;
    }

    const bullet = /^[-*•]\s+(.+)$/.exec(trimmed);
    const ordered = /^\d+[.、)]\s+(.+)$/.exec(trimmed);
    if (bullet || ordered) {
      flushPara();
      const isOrdered = !!ordered;
      if (!list || list.ordered !== isOrdered) {
        flushList();
        list = { ordered: isOrdered, items: [] };
      }
      list.items.push(bullet ? bullet[1] : ordered![1]);
      continue;
    }

    flushList();
    para.push(trimmed);
  }
  flushAll();
  return <>{out}</>;
}

export default memo(RichTextImpl);
