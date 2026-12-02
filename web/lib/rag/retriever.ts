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

/**
 * pgvector 余弦 top-k 检索（仅本人知识库；可按会话绑定知识库定向）。
 * vector 列是 Unsupported 类型，读走原生 SQL；camelCase 列名必须带双引号。
 */
export async function retrieve(
  userId: string,
  question: string,
  options: { knowledgeBaseId?: string; topK?: number } = {},
): Promise<RetrievedChunk[]> {
  const limit = options.topK ?? Number(process.env.RAG_TOP_K ?? 4);
  const queryVec = await embedQuery(question);
  const vecLiteral = `[${queryVec.join(',')}]`;
  const kbFilter = options.knowledgeBaseId
    ? Prisma.sql`AND c."knowledgeBaseId" = ${options.knowledgeBaseId}`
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
