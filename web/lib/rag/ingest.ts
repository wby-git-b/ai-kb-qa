import { randomUUID } from 'node:crypto';
import { chunkText } from '@ai-kb/core';
import { prisma } from '../db';
import { getServiceConfig } from '../env';
import { incCounter, observeHistogram } from '../metrics';
import { embedTexts } from '../llm/embedding';

/**
 * 入库流水线：文本 → 分块(带偏移量) → 向量化 → 原生 SQL 写 Chunk → READY。
 * 失败：文档置 FAILED + errorMessage，不抛出（由上传接口返回最终状态）。
 * 重试幂等：写入前先清空该文档已有的分块，避免重复。
 */
export async function ingestDocument(params: {
  documentId: string;
  knowledgeBaseId: string;
  text: string;
}): Promise<void> {
  const { documentId, knowledgeBaseId, text } = params;
  const env = getServiceConfig();
  const started = Date.now();

  try {
    await prisma.document.update({
      where: { id: documentId },
      data: { status: 'PROCESSING', errorMessage: null },
    });

    const chunks = chunkText(text, env.CHUNK_SIZE, env.CHUNK_OVERLAP);
    if (chunks.length === 0) {
      throw new Error('文档内容为空，无法分块');
    }

    const vectors = await embedTexts(chunks.map((c) => c.text));

    // embedding 是 Unsupported("vector(1536)") 列，必须原生 SQL；
    // 向量参数传 '[...]' 字符串 + ::vector 转换，camelCase 列名带双引号
    const inserts = chunks.map((chunk, i) =>
      prisma.$executeRaw`
        INSERT INTO "Chunk"
          (id, "documentId", "knowledgeBaseId", "chunkIndex", content, "startOffset", "endOffset", embedding, "createdAt")
        VALUES
          (${randomUUID()}, ${documentId}, ${knowledgeBaseId}, ${i}, ${chunk.text},
           ${chunk.start}, ${chunk.end}, ${`[${vectors[i].join(',')}]`}::vector, now())
      `,
    );

    await prisma.$transaction([
      prisma.chunk.deleteMany({ where: { documentId } }),
      ...inserts,
      prisma.document.update({
        where: { id: documentId },
        data: {
          status: 'READY',
          chunkCount: chunks.length,
          content: text,
          errorMessage: null,
        },
      }),
    ]);
    observeHistogram('ingest_duration_ms', Date.now() - started, { status: 'READY' }, undefined, '文档入库耗时');
    incCounter('ingest_total', { status: 'READY' }, 1, '文档入库次数（按结果分组）');
  } catch (err) {
    observeHistogram('ingest_duration_ms', Date.now() - started, { status: 'FAILED' }, undefined, '文档入库耗时');
    incCounter('ingest_total', { status: 'FAILED' }, 1, '文档入库次数（按结果分组）');
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[ingest] 文档 ${documentId} 入库失败: ${message}`);
    await prisma.document
      .update({
        where: { id: documentId },
        data: { status: 'FAILED', errorMessage: message },
      })
      .catch(() => undefined);
  }
}
