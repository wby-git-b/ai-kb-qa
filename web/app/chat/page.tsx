'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';

interface Conversation {
  id: string;
  title: string;
  knowledgeBaseId: string | null;
  _count?: { messages: number };
}
interface Kb {
  id: string;
  name: string;
}

export default function ChatListPage() {
  const router = useRouter();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [kbs, setKbs] = useState<Kb[]>([]);
  const [kbId, setKbId] = useState('');

  async function load() {
    try {
      const [convs, kbList] = await Promise.all([
        api<Conversation[]>('/conversations'),
        api<Kb[]>('/kb'),
      ]);
      setConversations(convs);
      setKbs(kbList);
      if (kbList.length > 0) setKbId((prev) => prev || kbList[0].id);
    } catch (err) {
      if ((err as Error).message.includes('未登录')) router.push('/login');
    }
  }

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function create() {
    const conv = await api<Conversation>('/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ knowledgeBaseId: kbId || undefined }),
    });
    router.push(`/chat/${conv.id}`);
  }

  return (
    <div className="wrap" style={{ maxWidth: 720 }}>
      <div className="card">
        <h2>新会话</h2>
        <div className="row">
          <select value={kbId} onChange={(e) => setKbId(e.target.value)}>
            <option value="">不限知识库（全部）</option>
            {kbs.map((kb) => (
              <option key={kb.id} value={kb.id}>{kb.name}</option>
            ))}
          </select>
          <button className="inline" onClick={() => void create()}>开始对话</button>
        </div>
        <div className="hint">会话可绑定知识库做定向问答；回答带引用角标，点击跳转原文段落。</div>
      </div>

      <div className="card">
        <h2>历史会话（{conversations.length}）</h2>
        {conversations.length === 0 && <div className="hint">还没有会话。</div>}
        {conversations.map((conv) => (
          <Link key={conv.id} href={`/chat/${conv.id}`} className="list-item">
            <div className="grow">
              <div className="title">{conv.title}</div>
              <div className="meta">{conv._count?.messages ?? 0} 条消息</div>
            </div>
            <span className="badge gray">{conv.knowledgeBaseId ? '定向' : '全库'}</span>
          </Link>
        ))}
      </div>
    </div>
  );
}
