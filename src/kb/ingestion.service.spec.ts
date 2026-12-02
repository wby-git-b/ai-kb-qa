import { jest } from '@jest/globals';
import { extractText, IngestionService } from './ingestion.service';

// 宽松 mock 工厂：绕开 fn() 默认推断出的 never 参数
const fn = () => jest.fn<(...args: any[]) => any>();
type AnyMock = ReturnType<typeof fn>;

describe('extractText', () => {
  it('去 BOM、CRLF 归一、trim', () => {
    const buffer = Buffer.from('﻿hello\r\nworld  ', 'utf8');
    expect(extractText(buffer)).toBe('hello\nworld');
  });
});

describe('IngestionService', () => {
  let service: IngestionService;
  let prisma: {
    document: { update: AnyMock };
    $executeRaw: AnyMock;
    $transaction: AnyMock;
  };
  let embeddings: { embedTexts: AnyMock };

  beforeEach(() => {
    prisma = {
      document: { update: fn().mockResolvedValue({}) },
      $executeRaw: fn().mockResolvedValue(1),
      $transaction: fn().mockResolvedValue([]),
    };
    embeddings = {
      embedTexts: fn().mockResolvedValue([[0.5, 0.5], [0.3, 0.7]]),
    };
    service = new IngestionService(prisma as never, embeddings as never);
  });

  it('成功路径：PROCESSING → 写 chunk（原生 SQL，每块一条）→ READY', async () => {
    const text = 'x'.repeat(1500); // size=1000 overlap=200 → 2 块
    await service.ingest({
      documentId: 'doc1',
      knowledgeBaseId: 'kb1',
      text,
      chunkSize: 1000,
      chunkOverlap: 200,
    });

    expect(embeddings.embedTexts).toHaveBeenCalledTimes(1);
    expect(embeddings.embedTexts.mock.calls[0][0]).toHaveLength(2);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    // $executeRaw 以模板标签形式调用，每块一次
    expect(prisma.$executeRaw).toHaveBeenCalledTimes(2);

    const [firstCall] = prisma.$executeRaw.mock.calls;
    // 模板标签调用签名：(strings, ...values)；第 6 个值为向量字符串 '[...]'
    expect(firstCall[0][0]).toContain('INSERT INTO "Chunk"');
    expect(String(firstCall[6])).toMatch(/^\[.*\]$/);

    expect(prisma.document.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { status: 'READY', chunkCount: 2 },
      }),
    );
  });

  it('空文本：置 FAILED 并记录原因，不写 chunk', async () => {
    await service.ingest({ documentId: 'doc1', knowledgeBaseId: 'kb1', text: '   ' });
    expect(prisma.$transaction).not.toHaveBeenCalled();
    expect(prisma.document.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: {
          status: 'FAILED',
          errorMessage: expect.stringContaining('无法分块'),
        },
      }),
    );
  });

  it('向量化失败：置 FAILED 且不抛出', async () => {
    embeddings.embedTexts.mockRejectedValue(new Error('embedding down'));
    await expect(
      service.ingest({ documentId: 'doc1', knowledgeBaseId: 'kb1', text: '内容' }),
    ).resolves.toBeUndefined();
    expect(prisma.document.update).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: { status: 'FAILED', errorMessage: 'embedding down' },
      }),
    );
  });
});
