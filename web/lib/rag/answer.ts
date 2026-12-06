import { generateText } from 'ai';
import { buildChatMessages } from '@ai-kb/core';
import { getModel } from '@/lib/llm';
import { retrieve, type RetrieveFilters } from './retriever';

export interface AnswerSource {
  n: number;
  filename: string;
  chunkIndex: number;
  score: number;
  startOffset: number | null;
  endOffset: number | null;
  content: string;
}

export interface RagAnswer {
  answer: string;
  sources: AnswerSource[];
}

/**
 * 非流式 RAG 问答（MCP ask / 脚本用）：检索 → 拼 Prompt → 一次性生成。
 * answer 正文里的【n】对应 sources 第 n 项；无召回时明确拒答，不硬编。
 */
export async function answerQuestion(
  userId: string,
  question: string,
  filters: RetrieveFilters = {},
): Promise<RagAnswer> {
  const retrieved = await retrieve(userId, question, filters);
  const sources: AnswerSource[] = retrieved.map((c, i) => ({
    n: i + 1,
    filename: c.filename,
    chunkIndex: c.chunkIndex,
    score: c.score,
    startOffset: c.startOffset,
    endOffset: c.endOffset,
    content: c.content,
  }));
  if (retrieved.length === 0) {
    return { answer: '知识库中没有找到与问题相关的资料，无法回答。', sources: [] };
  }
  const { system, messages } = buildChatMessages(question, retrieved);
  const { text } = await generateText({ model: getModel(), system, messages });
  return { answer: text, sources };
}
