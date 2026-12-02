import { randomUUID } from 'crypto';
import { prisma } from '../db';
import { embedTexts } from '../llm/embedding';
import { chunkText } from './chunker';

/**
 * 入库流水线：文本 → 分块(带偏移量) → 向量化 → 原生 SQL 写 Chunk → READY。
 * 失败：文档置 FAILED + errorMessage，不抛出。
 */
export async function ingestDocument(params: {
  documentId: string;
  knowledgeBaseId: string;
  text: string;
}): Promise<void> {
  const { documentId, knowledgeBaseId, text } = params;
  try {
    await prisma.document.update({
      where: { id: documentId },
      data: { status: 'PROCESSING' },
    });

    const chunks = chunkText(
      text,
      Number(process.env.CHUNK_SIZE ?? 1000),
      Number(process.env.CHUNK_OVERLAP ?? 200),
    );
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
    await prisma.$transaction(inserts);

    await prisma.document.update({
      where: { id: documentId },
      data: { status: 'READY', chunkCount: chunks.length, content: text },
    });
  } catch (err) {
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
