import { Prisma } from '@prisma/client';
import {
  escapeLike,
  extractSearchTerms,
  fuseRrf,
  type RetrievedChunk,
} from '@ai-kb/core';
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
  // 双通道各多召一截，融合后再截 topK——单路 topK 直接截会把另一路的命中挤掉
  const pool = Math.min(limit * 3, 30);

  const kbFilter = options.knowledgeBaseId
    ? Prisma.sql`AND c."knowledgeBaseId" = ${options.knowledgeBaseId}`
    : Prisma.empty;
  const filenameFilter = options.filename
    ? Prisma.sql`AND d.filename ILIKE ${'%' + escapeLike(options.filename) + '%'}`
    : Prisma.empty;
  const dateFromFilter = options.dateFrom
    ? Prisma.sql`AND d."createdAt" >= ${new Date(options.dateFrom)}`
    : Prisma.empty;
  const dateToFilter = options.dateTo
    ? Prisma.sql`AND d."createdAt" < ${new Date(
        new Date(options.dateTo).getTime() + 24 * 3600 * 1000,
      )}`
    : Prisma.empty;

  const selectColumns = Prisma.sql`
    c.id, c.content, c."chunkIndex", c."documentId", c."knowledgeBaseId", d.filename,
    c."startOffset", c."endOffset", d."createdAt" AS "docCreatedAt",
    1 - (c.embedding <=> ${vecLiteral}::vector) AS score
  `;
  const baseJoins = Prisma.sql`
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
  `;

  // 通道 1：向量余弦（语义相近）
  const vecPromise = prisma.$queryRaw<ChunkRow[]>`
    SELECT ${selectColumns}
    ${baseJoins}
    ORDER BY c.embedding <=> ${vecLiteral}::vector
    LIMIT ${pool}
  `;

  // 通道 2：关键词 ILIKE（编号/金额/专有名词——向量检索的盲区）
  const terms = extractSearchTerms(question);
  const termClauses = terms.map(
    (t) => Prisma.sql`c.content ILIKE ${'%' + escapeLike(t.text) + '%'}`,
  );
  const kwPromise =
    termClauses.length > 0
      ? prisma.$queryRaw<ChunkRow[]>`
          SELECT ${selectColumns}
          ${baseJoins}
            AND (${Prisma.join(termClauses, ' OR ')})
          ORDER BY c.embedding <=> ${vecLiteral}::vector
          LIMIT ${pool}
        `
      : Promise.resolve([] as ChunkRow[]);

  const [vecRows, kwRows] = await Promise.all([vecPromise, kwPromise]);

  // RRF 融合：向量按分数排、关键词按命中词权重和排，两路排名相加
  const toChunk = (row: ChunkRow): RetrievedChunk => ({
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
  });
  const byId = new Map<string, RetrievedChunk>();
  for (const row of [...vecRows, ...kwRows]) byId.set(row.id, toChunk(row));

  const vecRank = [...vecRows].map((r) => r.id);
  const kwRank = [...kwRows]
    .sort((a, b) => kwWeight(b.content, terms) - kwWeight(a.content, terms))
    .map((r) => r.id);
  const fused = fuseRrf([vecRank, kwRank]);

  return [...byId.values()]
    // 低分噪声直接丢弃，避免把不相关资料塞进 prompt（score 仍是向量相似度，口径不变）
    .filter((chunk) => chunk.score >= (options.minScore ?? env.RAG_MIN_SCORE))
    .sort((a, b) => (fused.get(b.chunkId) ?? 0) - (fused.get(a.chunkId) ?? 0))
    .slice(0, limit);
}

/** 命中检索词的权重和：关键词通道内部排序用 */
function kwWeight(content: string, terms: { text: string; weight: number }[]): number {
  return terms.reduce((sum, t) => (content.includes(t.text) ? sum + t.weight : sum), 0);
}
