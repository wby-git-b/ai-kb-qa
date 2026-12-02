import { Logger } from '@nestjs/common';
import {
  ChatMessage,
  ChatStreamOptions,
  LLMProvider,
} from '../llm-provider.interface';
import { parseOpenAiSseLine } from './sse-line.parser';

export interface OpenAILLMConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
}

/**
 * OpenAI 兼容流式对话（Node 22 原生 fetch，零额外依赖）。
 * 换 OPENAI_BASE_URL 即可对接 OpenAI / DeepSeek / Moonshot / Ollama / vLLM 等。
 */
export class OpenAILLMProvider implements LLMProvider {
  readonly name = 'openai';
  private readonly logger = new Logger(OpenAILLMProvider.name);

  constructor(private readonly config: OpenAILLMConfig) {}

  async *chatStream(
    messages: ChatMessage[],
    opts?: ChatStreamOptions,
  ): AsyncIterable<string> {
    const response = await fetch(`${this.config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({
        model: this.config.model,
        messages,
        stream: true,
        temperature: 0.3,
      }),
      signal: opts?.signal,
    });

    if (!response.ok || !response.body) {
      const detail = await response.text().catch(() => '');
      throw new Error(`LLM 请求失败: ${response.status} ${detail}`.trim());
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          const event = parseOpenAiSseLine(line);
          if (event?.type === 'token') {
            yield event.text;
          }
        }
      }
    } finally {
      if (opts?.signal?.aborted) {
        this.logger.debug('LLM 流已随客户端断开而中止');
      }
    }
  }
}
