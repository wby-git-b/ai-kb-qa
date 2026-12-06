'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { formatTime } from '@/lib/format';

interface ActivityItem {
  id: string;
  kind: string;
  target: string | null;
  detail: string | null;
  createdAt: string;
  actor: { name: string | null; email: string } | null;
}

/** kind → 一句话（target/detail 由服务端冗余存名字，删了对象也能看懂） */
const KIND_TEXT: Record<string, (a: ActivityItem) => string> = {
  kb_created: () => '创建了知识库',
  kb_renamed: (a) => (a.detail ? `重命名知识库（${a.detail}）` : '重命名知识库'),
  doc_uploaded: (a) => `上传了文档《${a.target}》`,
  doc_replaced: (a) => `替换了文档《${a.target}》`,
  doc_deleted: (a) => `删除了文档《${a.target}》`,
  doc_retried: (a) => `重试入库《${a.target}》`,
  member_added: (a) => `添加了成员 ${a.target}`,
  member_invited: (a) => `邀请了 ${a.target}`,
  member_joined: () => '接受邀请加入知识库',
  member_role_changed: (a) => `调整 ${a.target} 的角色（${a.detail}）`,
  member_removed: (a) => `移除了成员 ${a.target}`,
  member_left: () => '退出了知识库',
  invite_revoked: (a) => `撤销了对 ${a.target} 的邀请`,
};

const PAGE_SIZE = 20;

/** 知识库"最近动态"：谁做了什么的审计时间线（全员可见） */
export default function ActivityFeed({ kbId }: { kbId: string }) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);

  const load = useCallback(
    async (before?: string) => {
      const query = `?limit=${PAGE_SIZE}${before ? `&before=${encodeURIComponent(before)}` : ''}`;
      const data = await api<{ activities: ActivityItem[]; nextCursor: string | null }>(
        `/kb/${kbId}/activities${query}`,
      );
      setItems((prev) => (before ? [...(prev ?? []), ...data.activities] : data.activities));
      setCursor(data.nextCursor);
    },
    [kbId],
  );

  useEffect(() => {
    // 动态加载失败不阻塞页面主体
    void load().catch(() => setItems([]));
  }, [load]);

  async function loadMore() {
    if (!cursor || loadingMore) return;
    setLoadingMore(true);
    try {
      await load(cursor);
    } catch {
      // 静默：保留已有列表
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="card">
      <h2>最近动态</h2>
      {items === null && <div className="hint">加载中…</div>}
      {items !== null && items.length === 0 && <div className="hint">暂无动态。</div>}
      {(items ?? []).map((a) => (
        <div key={a.id} className="list-item" style={{ gap: 8 }}>
          <div className="grow">
            <div className="title" style={{ fontWeight: 400 }}>
              <strong>{a.actor?.name || a.actor?.email || '某成员'}</strong>{' '}
              {(KIND_TEXT[a.kind] ?? (() => a.detail || a.kind))(a)}
            </div>
          </div>
          <span className="meta" style={{ whiteSpace: 'nowrap' }}>{formatTime(a.createdAt)}</span>
        </div>
      ))}
      {cursor && (
        <button className="secondary" disabled={loadingMore} onClick={() => void loadMore()}>
          {loadingMore ? '加载中…' : '加载更早'}
        </button>
      )}
    </div>
  );
}
