import type { LanguageModelV4 } from '@ai-sdk/provider';

/**
 * LLM 可插拔：配置 OPENAI_API_KEY 走 OpenAI 兼容网关（Vercel AI SDK），
 * 未配置则用 MockLanguageModelV4 离线兜底（模拟流式 + 引用资料作答）。
 */
export function getModel(): LanguageModelV4 {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    return getMockModel();
  }
  // 动态 import 保持 mock 模式零外部依赖
  const { createOpenAICompatible } = require('@ai-sdk/openai-compatible') as typeof import('@ai-sdk/openai-compatible');
  const provider = createOpenAICompatible({
    name: 'llm-gateway',
    baseURL: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey,
  });
  return provider.chatModel(process.env.LLM_MODEL ?? 'gpt-4o-mini') as LanguageModelV4;
}

/** 离线 Mock：从 prompt 的【参考资料】块拼模板回答，小步流式产出 */
function getMockModel(): LanguageModelV4 {
  const { MockLanguageModelV4, convertArrayToReadableStream } =
    require('ai/test') as typeof import('ai/test');

  return new MockLanguageModelV4({
    doStream: async (options: unknown) => {
      const answer = composeMockAnswer(options);
      const tokens = answer.match(/[^，。；：！？、\n]+[，。；：！？、\n]?/g) ?? [answer];
      const parts = [
        { type: 'stream-start', warnings: [] },
        { type: 'text-start', id: 't1' },
        ...tokens.map((delta) => ({ type: 'text-delta', id: 't1', delta })),
        { type: 'text-end', id: 't1' },
        {
          type: 'finish',
          finishReason: 'stop',
          usage: {
            inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
            outputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
            totalTokens: 2,
          },
        },
      ];
      // mock 胶水：流分片的 usage 形状随 spec 版本演进，这里不做逐字段约束
      return { stream: convertArrayToReadableStream(parts as never[]) } as never;
    },
  });
}

function composeMockAnswer(options: unknown): string {
  const prompt = (options as { prompt?: Array<{ role: string; content: unknown }> }).prompt ?? [];
  const asText = (content: unknown): string =>
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content.map((c) => (typeof c === 'object' && c && 'text' in c ? String((c as { text: string }).text) : '')).join('')
        : '';

  const system = asText(prompt.find((m) => m.role === 'system')?.content);
  const question = asText([...prompt].reverse().find((m) => m.role === 'user')?.content);

  const sources: Array<{ filename: string; content: string }> = [];
  // 头部可能带（入库 日期）后缀，正则需兼容
  const blockRe = /【\d+】《([^》]+)》#\d+(?:（[^）]*）)?\n([\s\S]*?)(?=【\d+】《|$)/g;
  let match: RegExpExecArray | null;
  while ((match = blockRe.exec(system)) !== null) {
    sources.push({ filename: match[1], content: match[2].trim() });
  }

  if (sources.length === 0) {
    return `知识库中没有找到与「${question}」相关的资料。请先在知识库中上传文档后再提问。（本回答由 mock 模型生成，配置 OPENAI_API_KEY 后可切换真实 LLM）`;
  }
  const points = sources
    .map((s, i) => {
      // 取第一句实质正文（跳过 # 标题等短碎片，否则引用「资料」只剩个标题）
      const first =
        s.content
          .split(/[。！？\n]/)
          .map((x) => x.replace(/^[#*\s]+/, '').trim())
          .filter((x) => x.length >= 8)[0] ?? s.content;
      return `${i + 1}. 《${s.filename}》中提到：${first}。【${i + 1}】`;
    })
    .join('\n');
  return (
    `根据知识库内容，关于「${question}」的回答如下：\n\n${points}\n\n` +
    `综合以上 ${sources.length} 条资料，可以得出与问题相关的结论。` +
    `（本回答由 mock 模型生成，配置 OPENAI_API_KEY 后可切换真实 LLM）`
  );
}
