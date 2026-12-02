import { Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EmbeddingService } from '../llm/embedding.service';
import { PrismaService } from '../prisma/prisma.service';
import { chunkText } from '../rag/chunker';

/** 文档文本提取：仅支持 .txt/.md（v1 明确不支持 PDF） */
export function extractText(buffer: Buffer): string {
  return buffer
    .toString('utf8')
    .replace(/^﻿/, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

/**
 * 入库流水线：文本 → 分块 → 向量化 → 原生 SQL 写 Chunk（含 embedding）→ 置 READY。
 * 任一步失败：文档置 FAILED + errorMessage，不抛出（上传接口同步返回最终状态）。
 */
@Injectable()
export class IngestionService {
  private readonly logger = new Logger(IngestionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingService,
  ) {}

  async ingest(params: {
    documentId: string;
    knowledgeBaseId: string;
    text: string;
    chunkSize?: number;
    chunkOverlap?: number;
  }): Promise<void> {
    const { documentId, knowledgeBaseId, text } = params;
    try {
      await this.prisma.document.update({
        where: { id: documentId },
        data: { status: 'PROCESSING' },
      });

      const chunks = chunkText(text, params.chunkSize, params.chunkOverlap);
      if (chunks.length === 0) {
        throw new Error('文档内容为空，无法分块');
      }

      const vectors = await this.embeddings.embedTexts(chunks);

      // embedding 是 Unsupported("vector(1536)") 列，必须原生 SQL 插入；
      // 向量参数传 '[...]' 字符串 + ::vector 转换，camelCase 列名带双引号
      const inserts = chunks.map((content, i) =>
        this.prisma.$executeRaw`
          INSERT INTO "Chunk" (id, "documentId", "knowledgeBaseId", "chunkIndex", content, embedding, "createdAt")
          VALUES (${randomUUID()}, ${documentId}, ${knowledgeBaseId}, ${i}, ${content},
                  ${`[${vectors[i].join(',')}]`}::vector, now())
        `,
      );
      await this.prisma.$transaction(inserts);

      await this.prisma.document.update({
        where: { id: documentId },
        data: { status: 'READY', chunkCount: chunks.length },
      });
      this.logger.log(`文档 ${documentId} 入库完成：${chunks.length} 个分块`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.logger.warn(`文档 ${documentId} 入库失败: ${message}`);
      await this.prisma.document
        .update({
          where: { id: documentId },
          data: { status: 'FAILED', errorMessage: message },
        })
        .catch(() => undefined);
    }
  }
}
