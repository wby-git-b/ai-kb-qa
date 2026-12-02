import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DocumentStatus } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { extractText, IngestionService } from './ingestion.service';

const MAX_FILE_BYTES = 2 * 1024 * 1024;
const ALLOWED_EXTENSIONS = ['.txt', '.md'];

@Injectable()
export class DocumentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ingestion: IngestionService,
  ) {}

  /** 上传文档（内存中的文本文件）→ 同步走完入库流水线，返回最终状态 */
  async upload(
    userId: string,
    knowledgeBaseId: string,
    file: { originalname?: string; mimetype?: string; size: number; buffer: Buffer },
  ) {
    await this.requireKb(userId, knowledgeBaseId);

    const filename = file.originalname ?? 'untitled.txt';
    const ext = filename.slice(filename.lastIndexOf('.')).toLowerCase();
    if (!ALLOWED_EXTENSIONS.includes(ext)) {
      throw new BadRequestException('仅支持 .txt / .md 文件');
    }
    if (file.size > MAX_FILE_BYTES) {
      throw new BadRequestException('文件不能超过 2MB');
    }

    const text = extractText(file.buffer);
    if (!text) {
      throw new BadRequestException('文档内容为空');
    }

    const document = await this.prisma.document.create({
      data: {
        knowledgeBaseId,
        filename,
        mimeType: file.mimetype ?? 'text/plain',
        sizeBytes: file.size,
        status: DocumentStatus.PROCESSING,
      },
    });

    await this.ingestion.ingest({
      documentId: document.id,
      knowledgeBaseId,
      text,
    });

    return this.prisma.document.findUnique({ where: { id: document.id } });
  }

  async list(userId: string, knowledgeBaseId: string) {
    await this.requireKb(userId, knowledgeBaseId);
    return this.prisma.document.findMany({
      where: { knowledgeBaseId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(userId: string, knowledgeBaseId: string, documentId: string) {
    await this.requireKb(userId, knowledgeBaseId);
    const document = await this.prisma.document.findFirst({
      where: { id: documentId, knowledgeBaseId },
    });
    if (!document) {
      throw new NotFoundException('文档不存在');
    }
    return document;
  }

  async remove(userId: string, knowledgeBaseId: string, documentId: string) {
    await this.get(userId, knowledgeBaseId, documentId);
    await this.prisma.document.delete({ where: { id: documentId } });
    return { success: true };
  }

  /** 分块列表（不含向量），供人工核对入库效果 */
  async listChunks(userId: string, knowledgeBaseId: string, documentId: string) {
    await this.get(userId, knowledgeBaseId, documentId);
    return this.prisma.chunk.findMany({
      where: { documentId },
      orderBy: { chunkIndex: 'asc' },
      select: { id: true, chunkIndex: true, content: true, createdAt: true },
    });
  }

  private async requireKb(userId: string, knowledgeBaseId: string) {
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id: knowledgeBaseId, ownerId: userId },
    });
    if (!kb) {
      throw new NotFoundException('知识库不存在');
    }
    return kb;
  }
}
