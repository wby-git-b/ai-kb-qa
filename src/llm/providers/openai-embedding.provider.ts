import { EmbeddingProvider } from '../embedding-provider.interface';

export interface OpenAIEmbeddingConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  dimensions: number;
}

/**
 * OpenAI 兼容 /embeddings 接口（Node 22 原生 fetch）。
 * 输出维度必须为 config.dimensions（1536），不符会在运行时显式报错。
 */
export class OpenAIEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'openai';
  readonly dimensions: number;

  constructor(private readonly config: OpenAIEmbeddingConfig) {
    this.dimensions = config.dimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    const batchSize = 16;
    const results: number[][] = [];
    for (let i = 0; i < texts.length; i += batchSize) {
      const batch = texts.slice(i, i + batchSize);
      results.push(...(await this.embedBatch(batch)));
    }
    return results;
  }

  private async embedBatch(texts: string[]): Promise<number[][]> {
    const response = await fetch(`${this.config.baseUrl}/embeddings`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.config.apiKey}`,
      },
      body: JSON.stringify({ model: this.config.model, input: texts }),
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      throw new Error(`Embedding 请求失败: ${response.status} ${detail}`.trim());
    }
    const json = (await response.json()) as {
      data: Array<{ index: number; embedding: number[] }>;
    };
    // 按 index 对齐（接口可能乱序返回）
    const sorted = [...json.data].sort((a, b) => a.index - b.index);
    return sorted.map((item) => {
      if (item.embedding.length !== this.dimensions) {
        throw new Error(
          `Embedding 维度不一致：期望 ${this.dimensions}，实际 ${item.embedding.length}，` +
            `请检查 EMBEDDING_DIM 与模型 ${this.config.model} 是否匹配`,
        );
      }
      return item.embedding;
    });
  }
}
