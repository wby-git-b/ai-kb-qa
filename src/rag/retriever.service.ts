import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { EmbeddingService } from '../llm/embedding.service';
import { PrismaService } from '../prisma/prisma.service';
import { RetrievedChunk } from './prompt-builder';

interface ChunkRow {
  id: string;
  content: string;
  chunkIndex: number;
  documentId: string;
  filename: string;
  score: number;
}

/**
 * pgvector 余弦 top-k 检索。
 * 范围：仅当前用户自己的知识库；可选按会话绑定的知识库定向检索。
 * vector 列是 Unsupported 类型，读写均走原生 SQL；camelCase 列名必须带双引号。
 */
@Injectable()
export class RetrieverService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingService,
    private readonly config: ConfigService,
  ) {}

  async retrieve(
    userId: string,
    question: string,
    knowledgeBaseId?: string,
    topK?: number,
  ): Promise<RetrievedChunk[]> {
    const limit = topK ?? Number(this.config.get('RAG_TOP_K') ?? 4);
    const queryVec = await this.embeddings.embedQuery(question);
    const vecLiteral = `[${queryVec.join(',')}]`;
    const kbFilter = knowledgeBaseId
      ? Prisma.sql`AND c."knowledgeBaseId" = ${knowledgeBaseId}`
      : Prisma.empty;

    const rows = await this.prisma.$queryRaw<ChunkRow[]>`
      SELECT c.id, c.content, c."chunkIndex", c."documentId", d.filename,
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
    }));
  }
}
