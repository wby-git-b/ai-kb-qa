import { Injectable } from '@nestjs/common';
import {
  ChatMessage,
  ChatStreamOptions,
  LLMProvider,
} from '../llm-provider.interface';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Mock LLM：从 prompt 的【参考资料】块拼一段"看起来像回答"的模板答案并流式产出。
 * 默认每 4 字一个 token、间隔 20ms，模拟真实流式效果；测试可传 delayMs=0。
 */
@Injectable()
export class MockLLMProvider implements LLMProvider {
  readonly name = 'mock';

  constructor(private readonly delayMs = 20) {}

  async *chatStream(
    messages: ChatMessage[],
    opts?: ChatStreamOptions,
  ): AsyncIterable<string> {
    const answer = this.composeAnswer(messages);
    for (const token of this.tokenize(answer)) {
      if (opts?.signal?.aborted) {
        return;
      }
      await sleep(this.delayMs);
      yield token;
    }
  }

  /** 拼装模拟回答：逐条引用参考资料要点，末尾注明 mock 身份 */
  private composeAnswer(messages: ChatMessage[]): string {
    const system = messages.find((m) => m.role === 'system')?.content ?? '';
    const question =
      [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const sources = this.parseSources(system);

    if (sources.length === 0) {
      return (
        `知识库中没有找到与「${question}」相关的资料。` +
        `请先在知识库中上传文档后再提问。（本回答由 mock 模型生成，配置 OPENAI_API_KEY 后可切换真实 LLM）`
      );
    }

    const points = sources
      .map((s, i) => {
        const first = s.content.split(/[。！？\n]/).filter(Boolean)[0] ?? s.content;
        return `${i + 1}. 《${s.filename}》中提到：${first}。【${i + 1}】`;
      })
      .join('\n');

    return (
      `根据知识库内容，关于「${question}」的回答如下：\n\n${points}\n\n` +
      `综合以上 ${sources.length} 条资料，可以得出与问题相关的结论。` +
      `（本回答由 mock 模型生成，配置 OPENAI_API_KEY 后可切换真实 LLM）`
    );
  }

  /** 解析 prompt 中的 【n】《filename》#chunkIndex 资料块 */
  private parseSources(system: string): Array<{ filename: string; content: string }> {
    const sources: Array<{ filename: string; content: string }> = [];
    const blockRe = /【\d+】《([^》]+)》#\d+\n([\s\S]*?)(?=【\d+】《|$)/g;
    let match: RegExpExecArray | null;
    while ((match = blockRe.exec(system)) !== null) {
      sources.push({ filename: match[1], content: match[2].trim() });
    }
    return sources;
  }

  /** 按标点/换行切成小 token，模拟流式输出 */
  private tokenize(text: string): string[] {
    return text.match(/[^，。；：！？、\n]+[，。；：！？、\n]?/g) ?? [text];
  }
}
