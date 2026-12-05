/**
 * 入库并发安全回归：同文档并发 ingest / 双击重试不产生重复分块。
 * 防线两层：文档级 pg_advisory_xact_lock 串行化 + (documentId, chunkIndex) 唯一约束兜底。
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { prisma } from '@/lib/db';
import { ingestDocument } from '@/lib/rag/ingest';
import { resetState } from '../helpers/api';

const TEXT = '# 报销制度\n\n' + '报销单须在每月 25 日前提交，逾期需说明原因。'.repeat(300);

async function seedDoc(): Promise<{ documentId: string; knowledgeBaseId: string }> {
  const user = await prisma.user.create({
    data: { email: `u-${randomUUID().slice(0, 8)}@test.local`, passwordHash: 'x' },
  });
  const kb = await prisma.knowledgeBase.create({
    data: { name: '并发库', ownerId: user.id },
  });
  const doc = await prisma.document.create({
    data: {
      knowledgeBaseId: kb.id,
      filename: '报销制度.md',
      mimeType: 'text/markdown',
      sizeBytes: TEXT.length,
      content: TEXT,
      status: 'PENDING',
    },
  });
  return { documentId: doc.id, knowledgeBaseId: kb.id };
}

beforeEach(async () => {
  await resetState();
});

describe('入库并发安全', () => {
  it('同文档并发 ingest 两次：分块不重复、chunkCount 与实际一致', async () => {
    const { documentId, knowledgeBaseId } = await seedDoc();

    await Promise.all([
      ingestDocument({ documentId, knowledgeBaseId, text: TEXT }),
      ingestDocument({ documentId, knowledgeBaseId, text: TEXT }),
    ]);

    const rows = await prisma.chunk.findMany({
      where: { documentId },
      select: { chunkIndex: true },
    });
    expect(rows.length).toBeGreaterThan(1);
    // 无重复 chunkIndex：deleteMany+insert 在锁下串行，不会交错出双份
    expect(new Set(rows.map((r) => r.chunkIndex)).size).toBe(rows.length);

    const doc = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
    expect(doc.status).toBe('READY');
    expect(doc.chunkCount).toBe(rows.length);
  });

  it('(documentId, chunkIndex) 唯一约束兜底：重复序号写入被拒', async () => {
    const { documentId, knowledgeBaseId } = await seedDoc();
    const insert = (chunkIndex: number) =>
      prisma.$executeRaw`
        INSERT INTO "Chunk" (id, "documentId", "knowledgeBaseId", "chunkIndex", content, "createdAt")
        VALUES (${randomUUID()}, ${documentId}, ${knowledgeBaseId}, ${chunkIndex}, 'x', now())
      `;

    await insert(0);
    await expect(insert(0)).rejects.toThrow();
  });

  it('超过单批向量化大小的文档：分批 embed 后完整入库', async () => {
    const { documentId, knowledgeBaseId } = await seedDoc();
    // 约 43 分块（默认 1000/200 参数下），越过 EMBED_BATCH=32 的批边界
    const big = '# 大文档\n\n' + '内容段落，用于分块。'.repeat(3400);

    await ingestDocument({ documentId, knowledgeBaseId, text: big });

    const doc = await prisma.document.findUniqueOrThrow({ where: { id: documentId } });
    expect(doc.status).toBe('READY');
    const count = await prisma.chunk.count({ where: { documentId } });
    expect(count).toBeGreaterThan(32);
    expect(doc.chunkCount).toBe(count);
  });
});
