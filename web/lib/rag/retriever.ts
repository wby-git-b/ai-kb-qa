import { Prisma } from '@prisma/client';
import type { RetrievedChunk } from '@ai-kb/core';
import { prisma } from '../db';
import { getServiceConfig } from '../env';
import { incCounter, observeHistogram } from '../metrics';
import { embedQuery } from '../llm/embedding';

interface ChunkRow {
  id: string;
  content: string;
  chunkIndex: number;
  documentId: string;
  knowledgeBaseId: string;
  filename: string;
  score: number;
  startOffset: number | null;
  endOffset: number | null;
  docCreatedAt: Date;
}

export interface RetrieveFilters {
  /** 会话绑定的知识库；不传则检索该用户全部知识库 */
  knowledgeBaseId?: string;
  /** 文件名模糊匹配（可用作目录/主题过滤，如"报销"或"docs/"） */
  filename?: string;
  /** 文档创建日期范围（YYYY-MM-DD），含边界 */
  dateFrom?: string;
  dateTo?: string;
  topK?: number;
  /** 相似度下限；缺省用服务配置 RAG_MIN_SCORE。检索测试台可传 0 看全量候选 */
  minScore?: number;
}

/**
 * pgvector 余弦 top-k 检索（本人 + 成员共享的知识库；支持知识库/文件名/日期过滤）。
 * vector 列是 Unsupported 类型，读走原生 SQL；camelCase 列名必须带双引号。
 */
export async function retrieve(
  userId: string,
  question: string,
  options: RetrieveFilters = {},
): Promise<RetrievedChunk[]> {
  const started = Date.now();
  try {
    const chunks = await retrieveInner(userId, question, options);
    observeHistogram('retrieval_duration_ms', Date.now() - started, {}, undefined, '向量检索耗时');
    incCounter(
      'retrieval_queries_total',
      { hit: chunks.length > 0 ? 'true' : 'false' },
      1,
      '向量检索次数（按是否命中分组）',
    );
    return chunks;
  } catch (err) {
    observeHistogram('retrieval_duration_ms', Date.now() - started, {}, undefined, '向量检索耗时');
    incCounter('retrieval_errors_total', {}, 1, '向量检索失败次数');
    throw err;
  }
}

async function retrieveInner(
  userId: string,
  question: string,
  options: RetrieveFilters = {},
): Promise<RetrievedChunk[]> {
  const env = getServiceConfig();
  const limit = options.topK ?? env.RAG_TOP_K;
  const queryVec = await embedQuery(question);
  const vecLiteral = `[${queryVec.join(',')}]`;

  const kbFilter = options.knowledgeBaseId
    ? Prisma.sql`AND c."knowledgeBaseId" = ${options.knowledgeBaseId}`
    : Prisma.empty;
  const filenameFilter = options.filename
    ? Prisma.sql`AND d.filename ILIKE ${'%' + options.filename + '%'}`
    : Prisma.empty;
  const dateFromFilter = options.dateFrom
    ? Prisma.sql`AND d."createdAt" >= ${new Date(options.dateFrom)}`
    : Prisma.empty;
  const dateToFilter = options.dateTo
    ? Prisma.sql`AND d."createdAt" < ${new Date(
        new Date(options.dateTo).getTime() + 24 * 3600 * 1000,
      )}`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<ChunkRow[]>`
    SELECT c.id, c.content, c."chunkIndex", c."documentId", c."knowledgeBaseId", d.filename,
           c."startOffset", c."endOffset", d."createdAt" AS "docCreatedAt",
           1 - (c.embedding <=> ${vecLiteral}::vector) AS score
    FROM "Chunk" c
    JOIN "Document" d ON d.id = c."documentId"
    JOIN "KnowledgeBase" kb ON kb.id = c."knowledgeBaseId"
    WHERE c.embedding IS NOT NULL
      AND d.status = 'READY'
      AND (
        kb."ownerId" = ${userId}
        OR EXISTS (
          SELECT 1 FROM "KbMember" m
          WHERE m."knowledgeBaseId" = kb.id AND m."userId" = ${userId}
        )
      )
      ${kbFilter}
      ${filenameFilter}
      ${dateFromFilter}
      ${dateToFilter}
    ORDER BY c.embedding <=> ${vecLiteral}::vector
    LIMIT ${limit}
  `;

  return rows
    .map((row) => ({
      chunkId: row.id,
      documentId: row.documentId,
      knowledgeBaseId: row.knowledgeBaseId,
      filename: row.filename,
      chunkIndex: row.chunkIndex,
      content: row.content,
      score: Number(row.score),
      startOffset: row.startOffset,
      endOffset: row.endOffset,
      docCreatedAt: row.docCreatedAt.toISOString(),
    }))
    // 低分噪声直接丢弃，避免把不相关资料塞进 prompt
    .filter((chunk) => chunk.score >= (options.minScore ?? env.RAG_MIN_SCORE));
}
