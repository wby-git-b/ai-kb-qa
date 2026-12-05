'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, isUnauthorized } from '@/lib/client';
import { formatTime } from '@/lib/format';
import { useConfirm } from '@/components/confirm';
import { useToast } from '@/components/toast';
import Skeleton from '@/components/skeleton';

interface Conversation {
  id: string;
  title: string;
  knowledgeBaseId: string | null;
  _count: { messages: number };
  updatedAt: string;
}

interface Kb {
  id: string;
  name: string;
}

export default function ChatListPage() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [convs, setConvs] = useState<Conversation[] | null>(null);
  const [kbs, setKbs] = useState<Kb[]>([]);
  const [kbId, setKbId] = useState('');
  const [error, setError] = useState('');
  const [renaming, setRenaming] = useState<string | null>(null);
  const [renameText, setRenameText] = useState('');
  const [query, setQuery] = useState('');

  async function load() {
    try {
      const [convList, kbList] = await Promise.all([
        api<Conversation[]>('/conversations'),
        api<Kb[]>('/kb'),
      ]);
      setConvs(convList);
      setKbs(kbList);
    } catch (err) {
      const message = (err as Error).message;
      if (isUnauthorized(err)) router.push('/login');
      else setError(message);
    }
  }

  const filtered = (convs ?? []).filter((conv) =>
    conv.title.toLowerCase().includes(query.trim().toLowerCase()),
  );

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function start() {
    try {
      const conv = await api<Conversation>('/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledgeBaseId: kbId || undefined }),
      });
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  async function remove(conv: Conversation) {
    const ok = await confirm({
      title: '删除会话',
      body: `确定删除「${conv.title}」？消息将一并删除，不可恢复。`,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/conversations/${conv.id}`, { method: 'DELETE' });
      toast('ok', '会话已删除');
      await load();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function rename(conv: Conversation) {
    const title = renameText.trim();
    if (!title) return;
    try {
      await api(`/conversations/${conv.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title }),
      });
      setRenaming(null);
      toast('ok', '已重命名');
      await load();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  return (
    <div className="wrap">
      <div className="card">
        <h2>开始新会话</h2>
        <div className="row">
          <select value={kbId} onChange={(e) => setKbId(e.target.value)} aria-label="选择知识库">
            <option value="">全部知识库（自动检索）</option>
            {kbs.map((kb) => (
              <option key={kb.id} value={kb.id}>{kb.name}</option>
            ))}
          </select>
          <button className="inline" onClick={() => void start()}>开始对话</button>
        </div>
        <div className="hint">定向知识库可聚焦资料范围；不选则在你能访问的全部库中检索。</div>
        {error && <div className="status err">{error}</div>}
      </div>

      <div className="card">
        <h2>历史会话（{convs?.length ?? '…'}）</h2>
        {(convs?.length ?? 0) > 5 && (
          <input
            placeholder="搜索会话标题"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 10 }}
          />
        )}
        {!convs && <Skeleton lines={3} />}
        {convs?.length === 0 && <div className="hint">还没有会话，开始第一个吧。</div>}
        {convs && convs.length > 0 && filtered.length === 0 && (
          <div className="hint">没有匹配「{query}」的会话。</div>
        )}
        {filtered.map((conv) => (
          <div key={conv.id} className="list-item">
            {renaming === conv.id ? (
              <div className="grow row">
                <input
                  value={renameText}
                  maxLength={60}
                  autoFocus
                  onChange={(e) => setRenameText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) void rename(conv);
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
                <button className="inline" onClick={() => void rename(conv)}>保存</button>
                <button className="inline secondary" onClick={() => setRenaming(null)}>取消</button>
              </div>
            ) : (
              <>
                <Link href={`/chat/${conv.id}`} className="grow" style={{ color: 'inherit' }}>
                  <div className="title">{conv.title}</div>
                  <div className="meta">
                    {conv._count.messages} 条消息 ·{' '}
                    {formatTime(conv.updatedAt)}
                  </div>
                </Link>
                {conv.knowledgeBaseId
                  ? <span className="badge gray">定向知识库</span>
                  : <span className="badge gray">全库检索</span>}
                <button
                  className="inline secondary"
                  onClick={() => {
                    setRenaming(conv.id);
                    setRenameText(conv.title);
                  }}
                >
                  重命名
                </button>
                <button className="inline danger" onClick={() => void remove(conv)}>删除</button>
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
