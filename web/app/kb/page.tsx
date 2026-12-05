'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import Skeleton from '@/components/skeleton';

interface Kb {
  id: string;
  name: string;
  description: string | null;
  role?: 'owner' | 'editor' | 'viewer';
  _count?: { documents: number };
}

export default function KbListPage() {
  const router = useRouter();
  // null = 加载中（与空数组区分：加载态不能伪装成"还没有知识库"）
  const [kbs, setKbs] = useState<Kb[] | null>(null);
  const [name, setName] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');

  const filtered = (kbs ?? []).filter((kb) =>
    !query.trim() ||
    `${kb.name} ${kb.description ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()),
  );

  async function load() {
    try {
      setKbs(await api<Kb[]>('/kb'));
    } catch (err) {
      if ((err as Error).message.includes('未登录')) router.push('/login');
      else setStatus((err as Error).message);
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    if (!name.trim()) return;
    try {
      await api('/kb', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setName('');
      await load();
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  return (
    <div className="wrap">
      <div className="card">
        <h2>新建知识库</h2>
        <div className="row">
          <input
            placeholder="名称，如：产品手册"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) =>
              e.key === 'Enter' && !e.nativeEvent.isComposing && void create()
            }
          />
          <button className="inline" onClick={() => void create()}>创建</button>
        </div>
        {status && <div className="status err">{status}</div>}
      </div>

      <div className="card">
        <h2>我的知识库（{kbs === null ? '…' : kbs.length}）</h2>
        {kbs !== null && kbs.length > 3 && (
          <input
            placeholder="搜索名称或描述"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            style={{ marginBottom: 10 }}
          />
        )}
        {kbs === null && <Skeleton lines={3} />}
        {kbs !== null && kbs.length === 0 && (
          <div className="hint">还没有知识库，先创建一个。</div>
        )}
        {kbs !== null && kbs.length > 0 && filtered.length === 0 && (
          <div className="hint">没有匹配「{query}」的知识库。</div>
        )}
        {filtered.map((kb) => (
          <Link key={kb.id} href={`/kb/${kb.id}`} className="list-item">
            <div className="grow">
              <div className="title">{kb.name}</div>
              <div className="meta">{kb.description ?? '暂无描述'}</div>
            </div>
            {kb.role && kb.role !== 'owner' && (
              <span className="badge gray">共享 · {kb.role === 'editor' ? '可编辑' : '只读'}</span>
            )}
            <span className="badge">{kb._count?.documents ?? 0} 篇</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
