/** 检索命中的分块（携带原文偏移量，供引用溯源跳转） */
export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  /** 所属知识库；全库检索时用它定位引用回跳目标 */
  knowledgeBaseId?: string | null;
  filename: string;
  chunkIndex: number;
  content: string;
  /** 余弦相似度，1 为完全一致 */
  score: number;
  startOffset: number | null;
  endOffset: number | null;
  /** 文档入库时间（ISO），用于提示资料时效 */
  docCreatedAt?: string | null;
}

/** 对话历史中的一条消息 */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

/** 前端展示用的引用来源 */
export interface SourceRef {
  chunkId: string;
  documentId: string;
  /** 所属知识库；缺失时前端只能退回知识库列表 */
  knowledgeBaseId?: string | null;
  filename: string;
  score: number;
  snippet: string;
  startOffset: number | null;
  endOffset: number | null;
  /** 文档入库时间（ISO），用于提示资料时效 */
  docCreatedAt?: string | null;
}

export interface ChunkBlock {
  text: string;
  /** 在归一化原文中的字符区间 [start, end) */
  start: number;
  end: number;
}
