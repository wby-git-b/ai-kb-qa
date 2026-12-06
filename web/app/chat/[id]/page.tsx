'use client';

import { DefaultChatTransport } from 'ai';
import { useChat } from '@ai-sdk/react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { copyToClipboard } from '@/lib/clipboard';
import { api, isUnauthorized } from '@/lib/client';
import { formatTime } from '@/lib/format';
import { loadChatPrefs, saveChatPrefs, type ChatPrefs } from '@/lib/prefs';
import type { ChatUIMessage, SourceRef } from '@/lib/types';
import { MessageBubble } from '@/components/message-bubble';
import { SourceDrawer, type CiteTarget } from '@/components/source-drawer';
import { useToast } from '@/components/toast';

interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceRef[] | null;
  engine: string | null;
  createdAt: string;
}

interface ConversationDetail {
  id: string;
  title: string;
  knowledgeBaseId: string | null;
  messages: ConversationMessage[];
  hasMore?: boolean;
}

const DEFAULT_TITLE = '新会话';
const PAGE_SIZE = 50;

/** 把 DB 消息映射为 UIMessage（含 data-sources / data-engine part） */
function toUiMessages(messages: ConversationMessage[]): ChatUIMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    parts: [
      { type: 'text', text: m.content },
      ...(m.sources?.length
        ? [{ type: 'data-sources' as const, id: `src-${m.id}`, data: m.sources }]
        : []),
      ...(m.engine
        ? [{ type: 'data-engine' as const, id: `eng-${m.id}`, data: { engine: m.engine } }]
        : []),
    ],
  }));
}

function messageSources(message: ChatUIMessage): SourceRef[] {
  for (const part of message.parts ?? []) {
    if (part.type === 'data-sources') return part.data;
  }
  return [];
}

function messageEngine(message: ChatUIMessage): string | null {
  for (const part of message.parts ?? []) {
    if (part.type === 'data-engine') return part.data.engine;
  }
  return null;
}

function messageText(message: ChatUIMessage): string {
  return (message.parts ?? [])
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('');
}

/**
 * 先取会话详情，再挂载对话视图。
 * useChat 的 Chat 实例只在挂载时创建一次，历史消息必须作为初始 messages 传入，
 * 因此不能"先渲染空 chat、再 setState 塞历史"（这样历史会被忽略）。
 */
export default function ChatPage() {
  const { id: conversationId } = useParams<{ id: string }>();
  const router = useRouter();
  const [conversation, setConversation] = useState<ConversationDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setConversation(null);
    setLoadError(null);

    api<ConversationDetail>(`/conversations/${conversationId}`)
      .then((data) => {
        if (!cancelled) setConversation(data);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        const message = err instanceof Error ? err.message : '加载失败';
        if (isUnauthorized(err)) {
          router.push('/login');
          return;
        }
        setLoadError(message);
      });

    return () => {
      cancelled = true;
    };
  }, [conversationId, router]);

  if (loadError) {
    return (
      <div className="chat-layout">
        <div className="row">
          <Link href="/chat">← 会话列表</Link>
        </div>
        <div className="status err">加载会话失败：{loadError}</div>
      </div>
    );
  }

  if (!conversation) {
    return (
      <div className="chat-layout">
        <div className="row">
          <Link href="/chat">← 会话列表</Link>
        </div>
        <div className="hint">正在加载会话…</div>
      </div>
    );
  }

  // key 保证切换会话时重建 Chat 实例，避免上一个会话的消息串进来
  return <ChatView key={conversation.id} conversation={conversation} />;
}

function ChatView({ conversation }: { conversation: ConversationDetail }) {
  const toast = useToast();
  const [input, setInput] = useState('');
  const [title, setTitle] = useState(conversation.title);
  const [older, setOlder] = useState<ConversationMessage[]>([]);
  const [hasMore, setHasMore] = useState(!!conversation.hasMore);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [cite, setCite] = useState<CiteTarget | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  // 引用点击开抽屉而不是新标签页：事件委托拦 a[href*="doc="]，保持"问答↔对照"不离页
  const onCiteClick = (e: React.MouseEvent) => {
    const anchor = (e.target as HTMLElement).closest('a[href*="doc="]') as HTMLAnchorElement | null;
    if (!anchor) return;
    const url = new URL(anchor.href, window.location.origin);
    const docId = url.searchParams.get('doc');
    if (!docId) return;
    e.preventDefault();
    setCite({
      kbId: url.pathname.split('/')[2] ?? conversation.knowledgeBaseId ?? '',
      docId,
      chunkId: url.searchParams.get('chunk'),
    });
  };

  // 已落库消息的发送时间（useChat 的流式消息没有持久化时间，不强行显示）
  const timeMap = useMemo(
    () =>
      Object.fromEntries(
        [...older, ...conversation.messages].map((m) => [m.id, m.createdAt] as const),
      ),
    [older, conversation.messages],
  );

  // 问答偏好：权威在服务端（User.prefs 跨设备生效），localStorage 只是缓存/未登录兜底
  const [prefs, setPrefs] = useState<ChatPrefs>(() => loadChatPrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  useEffect(() => {
    api<{ prefs: ChatPrefs }>('/auth/me')
      .then((me) => {
        setPrefs(me.prefs);
        saveChatPrefs(me.prefs);
      })
      .catch(() => {
        /* 未登录/失败：沿用本地缓存 */
      });
  }, []);

  /** 就地切换：本地缓存先行，服务端异步落库（换设备不丢） */
  function updatePrefs(next: ChatPrefs) {
    setPrefs(next);
    saveChatPrefs(next);
    void api('/auth/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefs: next }),
    }).catch(() => undefined);
  }

  // per-call body 带偏好：切换对下一条消息立即生效（transport body 与调用 body 合并）
  const requestBody = () => {
    const p = prefsRef.current;
    return { mode: p.mode === 'auto' ? undefined : p.mode, topK: p.topK };
  };

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        body: { conversationId: conversation.id },
      }),
    [conversation.id],
  );

  const { messages, sendMessage, status, error, stop, regenerate } = useChat<ChatUIMessage>({
    id: conversation.id,
    // 只在初始化时生效：此处已拿到完整历史，历史消息才能正确回显
    messages: toUiMessages(conversation.messages),
    transport,
    // 断线/刷新自动续传：GET /api/chat/:id/stream 重放，无流时服务端 204 安静跳过
    resume: true,
  });

  // 滚动跟随：仅当用户本就贴近底部时随新内容滚动；上翻读历史时不拽回
  const stickBottomRef = useRef(true);
  const onListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useEffect(() => {
    if (stickBottomRef.current) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages]);

  const busy = status === 'submitted' || status === 'streaming';

  async function loadOlder() {
    if (loadingOlder || older.length === 0 && !hasMore) return;
    const anchorId = older[0]?.id ?? conversation.messages[0]?.id;
    if (!anchorId) return;
    setLoadingOlder(true);
    try {
      const page = await api<ConversationDetail>(
        `/conversations/${conversation.id}?limit=${PAGE_SIZE}&before=${anchorId}`,
      );
      if (page.messages.length > 0) setOlder((prev) => [...page.messages, ...prev]);
      setHasMore(page.messages.length === PAGE_SIZE);
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setLoadingOlder(false);
    }
  }

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    // 与服务端 persistAnswer 保持一致：首次提问用问题前缀命名
    if (title === DEFAULT_TITLE) setTitle(text.slice(0, 30));
    sendMessage({ text }, { body: requestBody() });
    setInput('');
  }

  async function copyText(text: string) {
    if (await copyToClipboard(text)) {
      toast('ok', '已复制到剪贴板');
    } else {
      toast('err', '复制失败，请手动选择文本');
    }
  }

  // 流式消息与已落库消息共用 MessageBubble（复制/来源/时间只有一份实现）
  const renderMessage = (message: ChatUIMessage, streaming = false) => (
    <MessageBubble
      key={message.id}
      kbId={conversation.knowledgeBaseId}
      data={{
        role: message.role as 'user' | 'assistant',
        content: messageText(message),
        sources: messageSources(message),
        streaming,
        toolCount: (message.parts ?? []).filter((p) => p.type.startsWith('tool-')).length,
        engine: messageEngine(message),
        time: timeMap[message.id] ? formatTime(timeMap[message.id]) : null,
        onCopy: copyText,
      }}
    />
  );

  return (
    <div className="chat-layout">
      <div className="row chat-head">
        <div className="chat-head-left">
          <Link href="/chat">← 会话列表</Link>
          <strong className="chat-title">{title}</strong>
        </div>
        <div className="toolbar">
          {busy ? (
            <button className="inline secondary" onClick={stop}>停止生成</button>
          ) : (
            messages.length > 0 && (
              <button
                className="inline secondary"
                onClick={() => void regenerate({ body: requestBody() })}
                title="重新生成最后一条回答"
              >
                重新生成
              </button>
            )
          )}
          <span className="badge">
            {conversation.knowledgeBaseId ? '定向知识库' : '全库检索'}
          </span>
        </div>
      </div>

      <div className="msg-list" ref={listRef} onScroll={onListScroll} onClick={onCiteClick}>
        {hasMore && (
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="inline secondary" onClick={() => void loadOlder()} disabled={loadingOlder}>
              {loadingOlder ? '加载中…' : '加载更早消息'}
            </button>
          </div>
        )}
        {older.map((m) => (
          <MessageBubble
            key={m.id}
            kbId={conversation.knowledgeBaseId}
            data={{
              role: m.role,
              content: m.content,
              sources: m.sources,
              engine: m.engine,
              time: formatTime(m.createdAt),
              onCopy: copyText,
            }}
          />
        ))}
        {messages.length === 0 && older.length === 0 && (
          <div className="msg assistant">
            你好！输入问题开始提问。回答由模型实时流式生成，点击引用角标可跳转原文段落。
          </div>
        )}
        {messages.map((message, i) =>
          renderMessage(message, busy && i === messages.length - 1),
        )}
        {status === 'submitted' && (
          <div className="msg assistant">
            思考中…<span className="cursor" />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {error && (
        <div className="status err">
          出错：{error.message}
          {/* 错误态的"重试"= 重新生成：流已结束，resumeStream 只会收到 204 假装没反应。
              断线续传由 useChat 的 resume 自动完成，不需要用户手动点。 */}
          <button className="inline secondary" style={{ marginLeft: 10 }} onClick={() => void regenerate({ body: requestBody() })}>
            重新生成
          </button>
        </div>
      )}

      {/* 就地切换引擎/TopK：对下一条消息生效，回答标注实际引擎 */}
      <div className="ask-prefs">
        <label htmlFor="chat-mode">引擎</label>
        <select
          id="chat-mode"
          value={prefs.mode}
          onChange={(e) => updatePrefs({ ...prefs, mode: e.target.value as ChatPrefs['mode'] })}
        >
          <option value="auto">自动</option>
          <option value="rag">rag</option>
          <option value="agentic">agentic</option>
          <option value="pi">pi</option>
        </select>
        <label htmlFor="chat-topk">Top K</label>
        <select
          id="chat-topk"
          value={prefs.topK}
          onChange={(e) => updatePrefs({ ...prefs, topK: Number(e.target.value) })}
        >
          {Array.from({ length: 20 }, (_, i) => i + 1).map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
        <span className="hint">对下一条消息生效</span>
      </div>

      <div className="ask-row">
        <textarea
          placeholder="输入问题，Enter 发送，Shift+Enter 换行"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            // isComposing：中文输入法组词确认的 Enter 不触发发送
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button onClick={send} disabled={busy || !input.trim()}>
          {busy ? '生成中…' : '发送'}
        </button>
      </div>

      <SourceDrawer target={cite} onClose={() => setCite(null)} />
    </div>
  );
}

/** 已落库的更早消息：纯展示，不进 useChat 状态 */
