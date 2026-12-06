'use client';

import RichText from '@/components/rich-text';
import { SourceLine } from '@/components/source-line';
import type { SourceRef } from '@/lib/types';

export interface BubbleData {
  role: 'user' | 'assistant';
  content: string;
  sources?: SourceRef[] | null;
  /** 流式生成中：尾部光标，暂不渲染来源行 */
  streaming?: boolean;
  /** agent 工具调用次数（>0 显示"已检索知识库 ×N"） */
  toolCount?: number;
  /** 实际回答引擎（pi 失败会降级，标注的是真正干活的那个） */
  engine?: string | null;
  /** 已格式化的时间文本 */
  time?: string | null;
  onCopy: (text: string) => void;
}

/**
 * 消息气泡的唯一渲染实现：useChat 流式消息与已落库静态消息共用，
 * 避免复制/引用来源/时间戳在两条渲染路径里各写一套后漂移。
 */
export function MessageBubble({ data, kbId }: { data: BubbleData; kbId: string | null }) {
  const { role, content, sources, streaming, toolCount, engine, time, onCopy } = data;
  return (
    <div className={`msg ${role}`}>
      {role === 'assistant' && (toolCount ?? 0) > 0 && (
        <div>
          <span className="badge gray">已检索知识库 ×{toolCount}</span>
        </div>
      )}
      {role === 'assistant' ? (
        <RichText text={content} sources={sources ?? []} kbId={kbId} />
      ) : (
        content
      )}
      {role === 'assistant' && streaming && <span className="cursor" />}
      {role === 'assistant' && !streaming && content && (
        <div className="sources">
          <button className="inline secondary" onClick={() => onCopy(content)}>
            复制
          </button>
          <SourceLine sources={sources ?? []} kbId={kbId} />
          {engine && <span className="badge gray">{engine} 引擎</span>}
          {time && <span className="msg-time">{time}</span>}
        </div>
      )}
      {role === 'user' && time && <div className="msg-time">{time}</div>}
    </div>
  );
}
