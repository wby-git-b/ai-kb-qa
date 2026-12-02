/**
 * OpenAI 兼容接口 SSE 行解析（纯函数，便于单测）。
 * 输入一行（不含换行），输出：
 *  - { type: 'token', text }  收到增量文本
 *  - { type: 'done' }         收到 [DONE] 结束标记
 *  - null                     忽略（空行 / 非 data 行 / 坏 JSON / 空 delta）
 */
export type SseLineEvent =
  | { type: 'token'; text: string }
  | { type: 'done' };

export function parseOpenAiSseLine(line: string): SseLineEvent | null {
  const trimmed = line.trim();
  if (!trimmed || !trimmed.startsWith('data:')) {
    return null;
  }
  const payload = trimmed.slice('data:'.length).trim();
  if (payload === '[DONE]') {
    return { type: 'done' };
  }
  try {
    const json = JSON.parse(payload) as {
      choices?: Array<{ delta?: { content?: string } }>;
    };
    const content = json.choices?.[0]?.delta?.content;
    if (typeof content === 'string' && content.length > 0) {
      return { type: 'token', text: content };
    }
    return null;
  } catch {
    return null;
  }
}
