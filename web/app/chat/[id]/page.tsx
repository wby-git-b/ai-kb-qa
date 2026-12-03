'use client';

import { DefaultChatTransport } from 'ai';
import { useChat } from '@ai-sdk/react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/client';
import { loadChatPrefs } from '@/lib/prefs';
import type { ChatUIMessage, SourceRef } from '@/lib/types';
import RichText from '@/components/rich-text';
import { useToast } from '@/components/toast';

interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceRef[] | null;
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

/** 把 DB 消息映射为 UIMessage（含 data-sources part） */
function toUiMessages(messages: ConversationMessage[]): ChatUIMessage[] {
  return messages.map((m) => ({
    id: m.id,
    role: m.role,
    parts: [
      { type: 'text', text: m.content },
      ...(m.sources?.length
        ? [{ type: 'data-sources' as const, id: `src-${m.id}`, data: m.sources }]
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

function messageText(message: ChatUIMessage): string {
  return (message.parts ?? [])
    .map((p) => (p.type === 'text' ? p.text : ''))
    .join('');
}

/** 消息时间：今天只显时分，更早补年月日 */
function formatTime(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return sameDay
    ? hm
    : `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hm}`;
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
        if (message.includes('未登录')) {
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
  const bottomRef = useRef<HTMLDivElement>(null);

  // 已落库消息的发送时间（useChat 的流式消息没有持久化时间，不强行显示）
  const timeMap = useMemo(
    () =>
      Object.fromEntries(
        [...older, ...conversation.messages].map((m) => [m.id, m.createdAt] as const),
      ),
    [older, conversation.messages],
  );

  const transport = useMemo(() => {
    const prefs = loadChatPrefs();
    return new DefaultChatTransport({
      api: '/api/chat',
      body: {
        conversationId: conversation.id,
        mode: prefs.mode === 'auto' ? undefined : prefs.mode,
        topK: prefs.topK,
      },
    });
  }, [conversation.id]);

  const { messages, sendMessage, status, error, stop, regenerate } = useChat<ChatUIMessage>({
    id: conversation.id,
    // 只在初始化时生效：此处已拿到完整历史，历史消息才能正确回显
    messages: toUiMessages(conversation.messages),
    transport,
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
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
    sendMessage({ text });
    setInput('');
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast('ok', '已复制到剪贴板');
    } catch {
      toast('err', '复制失败，请手动选择文本');
    }
  }

  const renderMessage = (message: ChatUIMessage, streaming = false) => {
    const sources = messageSources(message);
    const text = messageText(message);
    const toolCount = (message.parts ?? []).filter((p) => p.type.startsWith('tool-')).length;
    return (
      <div key={message.id} className={`msg ${message.role}`}>
        {message.role === 'assistant' && toolCount > 0 && (
          <div>
            <span className="badge gray">已检索知识库 ×{toolCount}</span>
          </div>
        )}
        {message.role === 'assistant' ? (
          <RichText text={text} sources={sources} kbId={conversation.knowledgeBaseId} />
        ) : (
          text
        )}
        {message.role === 'assistant' && streaming && <span className="cursor" />}
        {message.role === 'assistant' && !streaming && text && (
          <div className="sources">
            <button className="inline secondary" onClick={() => void copyText(text)}>复制</button>
            {sources.length > 0 && (
              <span>引用来源：{sources.map((s) => `《${s.filename}》`).join(' ')}</span>
            )}
            {timeMap[message.id] && <span className="msg-time">{formatTime(timeMap[message.id])}</span>}
          </div>
        )}
        {message.role === 'user' && timeMap[message.id] && (
          <div className="msg-time">{formatTime(timeMap[message.id])}</div>
        )}
      </div>
    );
  };

  return (
    <div className="chat-layout">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <Link href="/chat">← 会话列表</Link>
          <strong style={{ marginLeft: 12 }}>{title}</strong>
        </div>
        <div className="toolbar">
          {busy ? (
            <button className="inline secondary" onClick={stop}>停止生成</button>
          ) : (
            messages.length > 0 && (
              <button
                className="inline secondary"
                onClick={() => void regenerate()}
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

      <div className="msg-list">
        {hasMore && (
          <div className="row" style={{ justifyContent: 'center' }}>
            <button className="inline secondary" onClick={() => void loadOlder()} disabled={loadingOlder}>
              {loadingOlder ? '加载中…' : '加载更早消息'}
            </button>
          </div>
        )}
        {older.map((m) => (
          <StaticMessage key={m.id} message={m} kbId={conversation.knowledgeBaseId} onCopy={copyText} />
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

      {error && <div className="status err">出错：{error.message}</div>}

      <div className="ask-row">
        <textarea
          placeholder="输入问题，Enter 发送，Shift+Enter 换行"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
        />
        <button onClick={send} disabled={busy || !input.trim()}>
          {busy ? '生成中…' : '发送'}
        </button>
      </div>
    </div>
  );
}

/** 已落库的更早消息：纯展示，不进 useChat 状态 */
function StaticMessage({
  message,
  kbId,
  onCopy,
}: {
  message: ConversationMessage;
  kbId: string | null;
  onCopy: (text: string) => void;
}) {
  return (
    <div className={`msg ${message.role}`}>
      {message.role === 'assistant' ? (
        <>
          <RichText text={message.content} sources={message.sources ?? []} kbId={kbId} />
          {message.content && (
            <div className="sources">
              <button className="inline secondary" onClick={() => onCopy(message.content)}>复制</button>
              {(message.sources ?? []).length > 0 && (
                <span>
                  引用来源：{(message.sources ?? []).map((s) => `《${s.filename}》`).join(' ')}
                </span>
              )}
              <span className="msg-time">{formatTime(message.createdAt)}</span>
            </div>
          )}
        </>
      ) : (
        <>
          {message.content}
          <div className="msg-time">{formatTime(message.createdAt)}</div>
        </>
      )}
    </div>
  );
}
