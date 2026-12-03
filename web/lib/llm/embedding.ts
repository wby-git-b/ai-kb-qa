import { createHash } from 'node:crypto';
import { mockEmbed } from '@ai-kb/core';
import { getServiceConfig } from '../env';
import { cacheGet, cacheSet } from '../redis';

const CACHE_TTL_SECONDS = 7 * 24 * 3600;

function cacheKey(text: string, provider: string, dimensions: number): string {
  const hash = createHash('sha256')
    .update(`${provider}:${dimensions}:${text}`)
    .digest('hex');
  return `emb:${hash}`;
}

/** 真实 embedding：OpenAI 兼容 /embeddings（AI SDK embedMany），瞬时故障带退避重试 */
async function realEmbed(texts: string[], dimensions: number): Promise<number[][]> {
  const env = getServiceConfig();
  const { embedMany } = await import('ai');
  const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');

  const provider = createOpenAICompatible({
    name: 'llm-gateway',
    baseURL: env.OPENAI_BASE_URL,
    apiKey: env.OPENAI_API_KEY ?? '',
  });

  const MAX_RETRIES = 2;
  let lastError: unknown;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt++) {
    try {
      const { embeddings } = await embedMany({
        model: provider.textEmbeddingModel(env.EMBEDDING_MODEL),
        values: texts,
      });
      return embeddings.map((vec) => {
        if (vec.length !== dimensions) {
          throw new Error(`Embedding 维度不一致：期望 ${dimensions}，实际 ${vec.length}`);
        }
        return vec;
      });
    } catch (err) {
      lastError = err;
      // 维度不一致是配置问题，重试无意义
      if (err instanceof Error && err.message.includes('维度不一致')) throw err;
      if (attempt < MAX_RETRIES) {
        await new Promise((r) => setTimeout(r, 500 * 2 ** attempt));
      }
    }
  }
  throw lastError;
}

async function embedTextsWithCache(
  texts: string[],
  dimensions: number,
): Promise<number[][]> {
  // cache-aside：同文本 7 天内不重复调上游
  const cached: Array<number[] | null> = await Promise.all(
    texts.map(async (t) => {
      const raw = await cacheGet(cacheKey(t, 'openai', dimensions));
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
    const fresh = await realEmbed(missingTexts, dimensions);
    await Promise.all(
      missingIdx.map((idx, i) =>
        cacheSet(
          cacheKey(texts[idx], 'openai', dimensions),
          JSON.stringify(fresh[i]),
          CACHE_TTL_SECONDS,
        ),
      ),
    );
    missingIdx.forEach((idx, i) => {
      cached[idx] = fresh[i];
    });
  }

  return cached as number[][];
}

export async function embedTexts(texts: string[]): Promise<number[][]> {
  const env = getServiceConfig();
  const dimensions = env.EMBEDDING_DIM;
  const useReal = env.EMBEDDING_PROVIDER === 'openai' && !!env.OPENAI_API_KEY;
  if (!useReal) {
    return mockEmbed(texts, dimensions);
  }
  return embedTextsWithCache(texts, dimensions);
}

export async function embedQuery(text: string): Promise<number[]> {
  const [vec] = await embedTexts([text]);
  return vec;
}
