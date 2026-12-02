import type { UIMessage } from 'ai';

export interface SourceRef {
  chunkId: string;
  documentId: string;
  filename: string;
  score: number;
  snippet: string;
  startOffset: number | null;
  endOffset: number | null;
}

/** 自定义 data part：data-sources 承载引用来源 */
export type ChatUIMessage = UIMessage<unknown, { sources: SourceRef[] }>;
