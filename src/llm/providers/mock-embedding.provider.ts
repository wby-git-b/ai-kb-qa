import { Injectable } from '@nestjs/common';
import { EmbeddingProvider } from '../embedding-provider.interface';

/** FNV-1a 32 位哈希（确定性，无依赖） */
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mock Embedding：字符 2-gram 哈希分桶 + L2 归一化的确定性伪向量。
 * 性质：同文同向量、维数恒 1536、共享字词的文本方向相近（够 RAG demo 区分）。
 * 配置 OPENAI_API_KEY 后由 OpenAIEmbeddingProvider 替换。
 */
@Injectable()
export class MockEmbeddingProvider implements EmbeddingProvider {
  readonly name = 'mock';
  readonly dimensions: number;

  constructor(dimensions = 1536) {
    this.dimensions = dimensions;
  }

  async embed(texts: string[]): Promise<number[][]> {
    return texts.map((text) => this.embedOne(text));
  }

  private embedOne(text: string): number[] {
    const vec = new Array<number>(this.dimensions).fill(0);
    const normalized = text.replace(/\s+/g, '');
    for (let i = 0; i < normalized.length - 1; i++) {
      const gram = normalized.slice(i, i + 2);
      vec[fnv1a(gram) % this.dimensions] += 1;
    }
    // L2 归一化；空文本保持零向量
    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    return norm > 0 ? vec.map((v) => v / norm) : vec;
  }
}
