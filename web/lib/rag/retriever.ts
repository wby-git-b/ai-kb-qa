import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import { embedQuery } from '../llm/embedding';
import type { RetrievedChunk } from './prompt-builder';

interface ChunkRow {
  id: string;
  content: string;
  chunkIndex: number;
  documentId: string;
  filename: string;
  score: number;
  startOffset: number | null;
  endOffset: number | null;
}

export interface RetrieveFilters {
  /** 文件名模糊匹配（可用作目录/主题过滤，如"报销"或"docs/"） */
  filename?: string;
  /** 文档创建日期范围（YYYY-MM-DD），含边界 */
  dateFrom?: string;
  dateTo?: string;
  topK?: number;
}

/**
 * pgvector 余弦 top-k 检索（仅本人知识库；支持文件名/日期过滤）。
 * vector 列是 Unsupported 类型，读走原生 SQL；camelCase 列名必须带双引号。
 */
export async function retrieve(
  userId: string,
  question: string,
  options: RetrieveFilters & { knowledgeBaseId?: string } = {},
): Promise<RetrievedChunk[]> {
  const limit = options.topK ?? Number(process.env.RAG_TOP_K ?? 4);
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
    ? Prisma.sql`AND d."createdAt" < ${new Date(options.dateTo).getTime() + 24 * 3600 * 1000}`
    : Prisma.empty;

  const rows = await prisma.$queryRaw<ChunkRow[]>`
    SELECT c.id, c.content, c."chunkIndex", c."documentId", d.filename,
           c."startOffset", c."endOffset",
           1 - (c.embedding <=> ${vecLiteral}::vector) AS score
    FROM "Chunk" c
    JOIN "Document" d ON d.id = c."documentId"
    JOIN "KnowledgeBase" kb ON kb.id = c."knowledgeBaseId"
    WHERE kb."ownerId" = ${userId}
      AND c.embedding IS NOT NULL
      AND d.status = 'READY'
      ${kbFilter}
      ${filenameFilter}
      ${dateFromFilter}
      ${dateToFilter}
    ORDER BY c.embedding <=> ${vecLiteral}::vector
    LIMIT ${limit}
  `;

  return rows.map((row) => ({
    chunkId: row.id,
    documentId: row.documentId,
    filename: row.filename,
    chunkIndex: row.chunkIndex,
    content: row.content,
    score: Number(row.score),
    startOffset: row.startOffset,
    endOffset: row.endOffset,
  }));
}
