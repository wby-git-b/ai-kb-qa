export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatStreamOptions {
  /** 客户端断开时中止上游生成 */
  signal?: AbortSignal;
}

/**
 * LLM 流式对话抽象：产出增量文本的异步迭代器。
 * 实现：MockLLMProvider（默认，无 Key 可跑）/ OpenAILLMProvider（OpenAI 兼容接口）。
 */
export interface LLMProvider {
  readonly name: string;
  chatStream(
    messages: ChatMessage[],
    opts?: ChatStreamOptions,
  ): AsyncIterable<string>;
}
