import type { SourceRef } from '@ai-kb/core';
import type { UIMessage } from 'ai';

export type { SourceRef } from '@ai-kb/core';

/** 自定义 data part：data-sources 承载引用来源，data-engine 标注实际回答引擎 */
export type ChatUIMessage = UIMessage<unknown, { sources: SourceRef[]; engine: { engine: string } }>;
