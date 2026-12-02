import { createHash } from 'crypto';
import { cacheGet, cacheSet } from '../redis';

const CACHE_TTL_SECONDS = 7 * 24 * 3600;
const DIMENSIONS = Number(process.env.EMBEDDING_DIM ?? 1536);

/** FNV-1a 32 位哈希（确定性，无依赖） */
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/** Mock 向量：字符 2-gram 哈希分桶 + L2 归一化（同文同向量、相似文本方向相近） */
function mockEmbedOne(text: string): number[] {
  const vec = new Array<number>(DIMENSIONS).fill(0);
  const normalized = text.replace(/\s+/g, '');
  for (let i = 0; i < normalized.length - 1; i++) {
    vec[fnv1a(normalized.slice(i, i + 2)) % DIMENSIONS] += 1;
  }
  const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
  return norm > 0 ? vec.map((v) => v / norm) : vec;
}

/** 真实 embedding：OpenAI 兼容 /embeddings（AI SDK embedMany） */
async function realEmbed(texts: string[]): Promise<number[][]> {
  const { embedMany } = await import('ai');
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
  const provider = createOpenAICompatible({
    name: 'llm-gateway',
    baseURL: process.env.OPENAI_BASE_URL ?? 'https://api.openai.com/v1',
    apiKey: process.env.OPENAI_API_KEY,
  });
  const { embeddings } = await embedMany({
    model: provider.textEmbeddingModel(process.env.EMBEDDING_MODEL ?? 'text-embedding-3-small'),
    values: texts,
  });
  return embeddings.map((vec) => {
    if (vec.length !== DIMENSIONS) {
      throw new Error(`Embedding 维度不一致：期望 ${DIMENSIONS}，实际 ${vec.length}`);
    }
    return vec;
  });
}

async function embedTexts(texts: string[]): Promise<number[][]> {
  const useReal = process.env.EMBEDDING_PROVIDER === 'openai' && !!process.env.OPENAI_API_KEY;
  if (!useReal) {
    return texts.map(mockEmbedOne);
  }

  // cache-aside：同文本 7 天内不重复调上游
  const cached: Array<number[] | null> = await Promise.all(
    texts.map(async (t) => {
      const raw = await cacheGet(cacheKey(t));
      return raw ? (JSON.parse(raw) as number[]) : null;
    }),
  );
  const missingIdx: number[] = [];
  const missingTexts: string[] = [];
  cached.forEach((vec, i) => {
    if (vec === null) {
      missingIdx.push(i);
      missingTexts.push(texts[i]);
    }
  });
  if (missingTexts.length > 0) {
    const fresh = await realEmbed(missingTexts);
    await Promise.all(
      missingIdx.map((idx, i) =>
        cacheSet(cacheKey(texts[idx]), JSON.stringify(fresh[i]), CACHE_TTL_SECONDS),
      ),
    );
    missingIdx.forEach((idx, i) => {
      cached[idx] = fresh[i];
    });
  }
  return cached as number[][];
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedTexts([text]);
  return vec;
}

export { embedTexts };

function cacheKey(text: string): string {
  return `emb:${createHash('sha256').update(`${process.env.EMBEDDING_PROVIDER ?? 'mock'}:${text}`).digest('hex')}`;
}
