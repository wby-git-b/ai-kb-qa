'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { api } from '@/lib/client';

export interface CiteTarget {
  /** 原文所属知识库（全库检索时来自引用自身） */
  kbId: string;
  docId: string;
  chunkId?: string | null;
}

interface DrawerChunk {
  id: string;
  startOffset: number | null;
  endOffset: number | null;
}

interface DrawerDoc {
  id: string;
  filename: string;
  content?: string | null;
  chunks?: DrawerChunk[];
}

/**
 * 对话内原文侧栏：点引用角标就地查看高亮原文，不打断"问答 ↔ 对照"闭环。
 * 复用 kb/[id] 查看器的偏移量高亮语义，抽屉里保留"在新页打开"作为次级入口。
 */
export function SourceDrawer({ target, onClose }: { target: CiteTarget | null; onClose: () => void }) {
  const [doc, setDoc] = useState<DrawerDoc | null>(null);
  const [error, setError] = useState('');
  const markRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!target) return;
    setDoc(null);
    setError('');
    api<DrawerDoc>(`/kb/${target.kbId}/documents/${target.docId}`)
      .then(setDoc)
      .catch((err: unknown) => setError(err instanceof Error ? err.message : '加载失败'));
  }, [target]);

  useEffect(() => {
    markRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [doc, target?.chunkId]);

  if (!target) return null;

  const fullHref = `/kb/${target.kbId}?doc=${target.docId}${
    target.chunkId ? `&chunk=${target.chunkId}` : ''
  }`;

  return (
    <>
      {/* 点遮罩关闭：抽屉是临时对照层，不是导航目的地 */}
      <div className="drawer-mask" onClick={onClose} />
      <aside className="source-drawer" role="dialog" aria-label="原文对照">
        <div className="drawer-head">
          <strong className="grow truncate">{doc?.filename ?? '原文'}</strong>
          <Link className="inline secondary" href={fullHref} target="_blank">
            新页打开
          </Link>
          <button className="inline secondary" onClick={onClose} aria-label="关闭原文对照">
            关闭
          </button>
        </div>
        <div className="drawer-body">
          {error && <div className="status err">{error}</div>}
          {!error && !doc && <div className="hint">加载原文中…</div>}
          {doc && renderContent(doc, target.chunkId, markRef)}
        </div>
      </aside>
    </>
  );
}

function renderContent(
  doc: DrawerDoc,
  chunkId: string | null | undefined,
  markRef: React.RefObject<HTMLElement | null>,
) {
  const text = doc.content ?? '';
  const active = doc.chunks?.find((c) => c.id === chunkId);
  if (!active || active.startOffset == null || active.endOffset == null) {
    return <pre className="drawer-text">{text}</pre>;
  }
  return (
    <pre className="drawer-text">
      {text.slice(0, active.startOffset)}
      <mark ref={markRef as React.RefObject<HTMLElement>}>
        {text.slice(active.startOffset, active.endOffset)}
      </mark>
      {text.slice(active.endOffset)}
    </pre>
  );
}
