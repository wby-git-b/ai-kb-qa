import { randomUUID } from 'node:crypto';
import { chunkText } from '@ai-kb/core';
import { prisma } from '../db';
import { getServiceConfig } from '../env';
import { incCounter, observeHistogram } from '../metrics';
import { embedTexts } from '../llm/embedding';

/** 用户可自救的校验错误：message 可直接回传给用户 */
class IngestValidationError extends Error {}

/** 向量化分批大小：一次 embedMany 全量会撞上游条数/时长限制（2MB 文档约 2000 分块） */
const EMBED_BATCH = 32;

async function embedBatched(texts: string[]): Promise<number[][]> {
  const out: number[][] = [];
  for (let i = 0; i < texts.length; i += EMBED_BATCH) {
    out.push(...(await embedTexts(texts.slice(i, i + EMBED_BATCH))));
  }
  return out;
}

/**
 * 入库流水线：文本 → 分块(带偏移量) → 向量化 → 原生 SQL 写 Chunk → READY。
 * 失败：文档置 FAILED + errorMessage，不抛出（由上传接口返回最终状态）。
 * 重试幂等：写入前先清空该文档已有的分块，避免重复。
 * 并发安全：落库事务内先取文档级 pg_advisory_xact_lock，
 * 双击重试/同名并发上传时串行执行 deleteMany+insert，不会交错出重复分块；
 * (documentId, chunkIndex) 唯一约束作兜底。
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
      throw new IngestValidationError('文档内容为空，无法分块');
    }

    const vectors = await embedBatched(chunks.map((c) => c.text));

    await prisma.$transaction(async (tx) => {
      // 文档级互斥：锁在事务上，提交/回滚自动释放。
      // 外层只取常量列：pg_advisory_xact_lock 返回 void，Prisma 无法反序列化
      await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${documentId}, 0))) AS l`;
      await tx.chunk.deleteMany({ where: { documentId } });

      // embedding 是 Unsupported("vector(1536)") 列，必须原生 SQL；
      // 向量参数传 '[...]' 字符串 + ::vector 转换，camelCase 列名带双引号
      for (let i = 0; i < chunks.length; i++) {
        const chunk = chunks[i];
        await tx.$executeRaw`
          INSERT INTO "Chunk"
            (id, "documentId", "knowledgeBaseId", "chunkIndex", content, "startOffset", "endOffset", embedding, "createdAt")
          VALUES
            (${randomUUID()}, ${documentId}, ${knowledgeBaseId}, ${i}, ${chunk.text},
             ${chunk.start}, ${chunk.end}, ${`[${vectors[i].join(',')}]`}::vector, now())
        `;
      }

      await tx.document.update({
        where: { id: documentId },
        data: {
          status: 'READY',
          chunkCount: chunks.length,
          content: text,
          errorMessage: null,
        },
      });
    });
    observeHistogram('ingest_duration_ms', Date.now() - started, { status: 'READY' }, undefined, '文档入库耗时');
    incCounter('ingest_total', { status: 'READY' }, 1, '文档入库次数（按结果分组）');
  } catch (err) {
    observeHistogram('ingest_duration_ms', Date.now() - started, { status: 'FAILED' }, undefined, '文档入库耗时');
    incCounter('ingest_total', { status: 'FAILED' }, 1, '文档入库次数（按结果分组）');
    const message = err instanceof Error ? err.message : String(err);
    console.warn(`[ingest] 文档 ${documentId} 入库失败: ${message}`);
    // errorMessage 会经 API 回传用户：只落受控短语，原始报错（SQL/上游细节）只进日志
    const userMessage =
      err instanceof IngestValidationError ? err.message : '入库失败，请重试或联系管理员';
    await prisma.document
      .update({
        where: { id: documentId },
        data: { status: 'FAILED', errorMessage: userMessage },
      })
      .catch(() => undefined);
  }
}
