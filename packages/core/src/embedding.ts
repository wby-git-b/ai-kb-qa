/** FNV-1a 32 位哈希（确定性，无依赖） */
export function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Mock 向量：字符 2-gram 哈希分桶 + L2 归一化。
 * 性质：同文同向量、维度确定、共享字词的文本方向相近（足够 RAG 演示与离线评测）。
 * 使用真实 provider 时不应调用此函数。
 */
export function mockEmbedOne(text: string, dimensions = 1536): number[] {
  const vec = new Array<number>(dimensions).fill(0);
  const normalized = text.replace(/\s+/g, '');
  for (let i = 0; i < normalized.length - 1; i++) {
    vec[fnv1a(normalized.slice(i, i + 2)) % dimensions] += 1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm > 0 ? vec.map((v) => v / norm) : vec;
}

export function mockEmbed(texts: string[], dimensions = 1536): number[][] {
  return texts.map((text) => mockEmbedOne(text, dimensions));
}

/** 余弦相似度（用于单测与本地校验；线上检索由 pgvector 计算） */
export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error('向量维度不一致');
  }
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  if (na === 0 || nb === 0) return 0;
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
