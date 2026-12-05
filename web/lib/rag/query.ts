import {
  buildRewriteMessages,
  heuristicStandaloneQuery,
  needsRewrite,
  type ChatTurn,
} from '@ai-kb/core';
import { getModel } from '@/lib/llm';

/**
 * 检索前把追问改写成独立问题（多轮检索断链修复）。
 * 策略：有真实 Key 时 LLM 改写，失败/离线走启发式拼接；无历史直接原样返回。
 */
export async function rewriteForRetrieval(
  question: string,
  history: ChatTurn[],
): Promise<string> {
  if (!needsRewrite(question, history)) return question;

  const fallback = heuristicStandaloneQuery(question, history);
  if (!process.env.OPENAI_API_KEY) return fallback;

  try {
    const { generateText } = await import('ai');
    const { text } = await generateText({
      model: getModel(),
      messages: [buildRewriteMessages(question, history)],
      maxOutputTokens: 80,
    });
    const rewritten = text.trim().replace(/^["'「]|["'」]$/g, '');
    // 改写结果过短/为空视为失败，退回启发式
    return rewritten.length >= 2 ? rewritten : fallback;
  } catch {
    return fallback;
  }
}
