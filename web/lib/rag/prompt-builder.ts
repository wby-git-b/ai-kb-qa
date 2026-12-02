export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  filename: string;
  chunkIndex: number;
  content: string;
  score: number;
  startOffset: number | null;
  endOffset: number | null;
}

export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

const MAX_CONTEXT_CHARS = 6000;
const MAX_HISTORY_MESSAGES = 6;

export const SYSTEM_PROMPT =
  '你是企业知识库问答助手。请仅依据下方【参考资料】回答用户问题，并在句末标注引用编号如【1】。' +
  '资料不足以回答时，明确说明"知识库中没有找到相关资料"，不要编造。回答使用简洁书面语，不要使用 emoji 表情符号。';

/**
 * 拼装对话消息：system(设定 + 编号资料块) + 最近历史 + 用户问题。
 * 资料总长超限按序截断。
 */
export function buildChatMessages(
  question: string,
  retrieved: RetrievedChunk[],
  history: ChatTurn[] = [],
): { system: string; messages: Array<{ role: 'user' | 'assistant'; content: string }> } {
  const blocks: string[] = [];
  let used = 0;
  for (const [i, chunk] of retrieved.entries()) {
    const block = `【${i + 1}】《${chunk.filename}》#${chunk.chunkIndex}\n${chunk.content}`;
    if (used + block.length > MAX_CONTEXT_CHARS && blocks.length > 0) break;
    blocks.push(block);
    used += block.length;
  }
  const contextSection =
    blocks.length > 0 ? `\n\n【参考资料】\n${blocks.join('\n')}` : '\n\n【参考资料】\n（无）';

  return {
    system: SYSTEM_PROMPT + contextSection,
    messages: [
      ...history.slice(-MAX_HISTORY_MESSAGES),
      { role: 'user' as const, content: question },
    ],
  };
}
