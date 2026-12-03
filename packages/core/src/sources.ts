import type { RetrievedChunk, SourceRef } from './types';

export interface NumberedSource {
  ref: SourceRef;
  /** 全局编号（1-based），与回答里的【n】一一对应 */
  n: number;
}

/**
 * 引用收集器：跨多次检索累积引用，按 chunkId 去重。
 * 同一分块被重复检索时返回既有编号，保证【n】始终能定位到 all[n-1]。
 */
export class SourceRefCollector {
  private readonly refs: SourceRef[] = [];
  private readonly indexByChunkId = new Map<string, number>();

  push(chunks: RetrievedChunk[]): NumberedSource[] {
    const out: NumberedSource[] = [];
    for (const chunk of chunks) {
      const existing = this.indexByChunkId.get(chunk.chunkId);
      if (existing !== undefined) {
        out.push({ ref: this.refs[existing], n: existing + 1 });
        continue;
      }

      const ref: SourceRef = {
        chunkId: chunk.chunkId,
        documentId: chunk.documentId,
        knowledgeBaseId: chunk.knowledgeBaseId ?? null,
        filename: chunk.filename,
        score: Number(chunk.score.toFixed(4)),
        snippet: chunk.content.slice(0, 120),
        startOffset: chunk.startOffset,
        endOffset: chunk.endOffset,
        docCreatedAt: chunk.docCreatedAt ?? null,
      };
      this.refs.push(ref);
      this.indexByChunkId.set(chunk.chunkId, this.refs.length - 1);
      out.push({ ref, n: this.refs.length });
    }
    return out;
  }

  get all(): readonly SourceRef[] {
    return this.refs;
  }

  get size(): number {
    return this.refs.length;
  }
}
