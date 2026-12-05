import type { ChatTurn } from './types';

/**
 * 多轮追问的检索断链修复：追问常含指代（"那第二种呢？"），
 * 裸问题去向量检索基本落空。先把"历史 + 当前问题"改写成独立问题再检索。
 * 本文件只放纯函数：启发式兜底 + LLM 改写的 prompt 构造，执行层在 web 侧。
 */

/**
 * 强指代特征：代词/回指/句末"呢"——无论长短都改写。
 * 一般疑问词（多少/哪些/怎么…）不算：它们会出现在自带上下文的长问题里。
 */
const ANAPHORA = /[那它这此其该]|上述|上面|前面|刚才|呢\s*[？?]?[」』"']*$|怎么说|怎么理解|展开说/;

/** 当前问题是否需要结合历史改写成独立检索式 */
export function needsRewrite(question: string, history: ChatTurn[]): boolean {
  if (history.length === 0) return false;
  if (!history.some((t) => t.role === 'user')) return false;
  const q = question.trim();
  if (!q) return false;
  // 长问题一般自带完整上下文；短问题或带强指代的才改写
  return q.length < 24 || ANAPHORA.test(q);
}

/**
 * 启发式独立问题：拼上最近一次用户提问作上下文（无 LLM / 改写失败时兜底）。
 * 保留当前问题原貌在后，检索权重仍以它为主。
 */
export function heuristicStandaloneQuery(question: string, history: ChatTurn[]): string {
  const lastUser = [...history].reverse().find((t) => t.role === 'user');
  const context = lastUser?.content.trim().replace(/[？?。.!！\s]+$/, '');
  const current = question.trim();
  if (!context || context === current) return current;
  return `${context} ${current}`.slice(0, 200);
}

/**
 * LLM 改写用的消息（system + user）。
 * 要求只输出问题本身，避免改写结果混入答案污染检索。
 */
export function buildRewriteMessages(
  question: string,
  history: ChatTurn[],
): { role: 'user'; content: string } {
  const turns = history
    .slice(-6)
    .map((t) => `${t.role === 'user' ? '用户' : '助手'}：${t.content.slice(0, 200)}`)
    .join('\n');
  return {
    role: 'user',
    content:
      '把最后一条用户问题改写成一个独立、完整的检索查询（保留关键实体与数字，补全省略的主语/对象）。' +
      '只输出改写后的查询本身，不要解释、不要引号、不要句号。\n\n' +
      `对话历史：\n${turns || '（无）'}\n\n最后一条用户问题：${question.trim()}`,
  };
}
