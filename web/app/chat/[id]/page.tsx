'use client';

import { DefaultChatTransport } from 'ai';
import { useChat } from '@ai-sdk/react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '@/lib/client';
import type { ChatUIMessage, SourceRef } from '@/lib/types';

interface ConversationMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  sources: SourceRef[] | null;
}

interface ConversationDetail {
  id: string;
  title: string;
  knowledgeBaseId: string | null;
  messages: ConversationMessage[];
}

const DEFAULT_TITLE = '新会话';

/** 把 DB 消息映射为 UIMessage（含 data-sources part） */
function toUiMessages(conv: ConversationDetail): ChatUIMessage[] {
  return conv.messages.map((m) => ({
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

/** 文本渲染：【n】 → 引用角标（点击跳原文高亮） */
function renderWithCitations(text: string, sources: SourceRef[], kbId: string | null) {
  const parts = text.split(/【(\d+)】/g);
  return parts.map((part, i) => {
    if (i % 2 === 0) return part;
    const src = sources[Number(part) - 1];
    if (!src) return `【${part}】`;
    const href =
      kbId && src.documentId
        ? `/kb/${kbId}?doc=${src.documentId}&chunk=${src.chunkId}`
        : '/kb';
    return (
      <a key={i} className="cite" href={href} target="_blank" title={src.snippet}>
        {part}·{src.filename}
      </a>
    );
  });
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
  const [input, setInput] = useState('');
  const [title, setTitle] = useState(conversation.title);
  const bottomRef = useRef<HTMLDivElement>(null);

  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: '/api/chat',
        body: { conversationId: conversation.id },
      }),
    [conversation.id],
  );

  const { messages, sendMessage, status, error } = useChat<ChatUIMessage>({
    id: conversation.id,
    // 只在初始化时生效：此处已拿到完整历史，历史消息才能正确回显
    messages: toUiMessages(conversation),
    transport,
  });

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const busy = status === 'submitted' || status === 'streaming';

  function send() {
    const text = input.trim();
    if (!text || busy) return;
    // 与服务端 persistAnswer 保持一致：首次提问用问题前缀命名
    if (title === DEFAULT_TITLE) setTitle(text.slice(0, 30));
    sendMessage({ text });
    setInput('');
  }

  return (
    <div className="chat-layout">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <div>
          <Link href="/chat">← 会话列表</Link>
          <strong style={{ marginLeft: 12 }}>{title}</strong>
        </div>
        <span className="badge">
          {conversation.knowledgeBaseId ? '定向知识库' : '全库检索'}
        </span>
      </div>

      <div className="msg-list">
        {messages.length === 0 && (
          <div className="msg assistant">
            你好！输入问题开始提问。回答由模型实时流式生成，点击引用角标可跳转原文段落。
          </div>
        )}
        {messages.map((message) => {
          const sources = messageSources(message);
          const text = (message.parts ?? [])
            .map((p) => (p.type === 'text' ? p.text : ''))
            .join('');
          const toolCount = (message.parts ?? []).filter((p) =>
            p.type.startsWith('tool-'),
          ).length;
          return (
            <div key={message.id} className={`msg ${message.role}`}>
              {message.role === 'assistant' && toolCount > 0 && (
                <div>
                  <span className="badge gray">已检索知识库 ×{toolCount}</span>
                </div>
              )}
              {message.role === 'assistant'
                ? renderWithCitations(text, sources, conversation.knowledgeBaseId)
                : text}
              {message.role === 'assistant' &&
                busy &&
                message === messages[messages.length - 1] && <span className="cursor" />}
              {message.role === 'assistant' && sources.length > 0 && !busy && (
                <div className="sources">
                  引用来源：{sources.map((s) => `《${s.filename}》`).join(' ')}
                </div>
              )}
            </div>
          );
        })}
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
