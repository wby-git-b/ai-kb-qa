import { describe, expect, it } from 'vitest';
import type { SourceRef } from '@ai-kb/core';
import { buildCitationHref, groupSourcesByDoc } from '../lib/citation';

describe('buildCitationHref', () => {
  it('会话绑定知识库时用会话的库 ID', () => {
    expect(
      buildCitationHref('kb-session', {
        documentId: 'doc-1',
        chunkId: 'chunk-1',
        knowledgeBaseId: 'kb-source',
      }),
    ).toBe('/kb/kb-session?doc=doc-1&chunk=chunk-1');
  });

  it('全库检索（会话无库）时退回引用自带的库 ID', () => {
    expect(
      buildCitationHref(null, {
        documentId: 'doc-1',
        chunkId: 'chunk-1',
        knowledgeBaseId: 'kb-source',
      }),
    ).toBe('/kb/kb-source?doc=doc-1&chunk=chunk-1');
  });

  it('缺分块 ID 时仍打开文档，只是不带高亮定位', () => {
    expect(
      buildCitationHref('kb-1', { documentId: 'doc-1', chunkId: null }),
    ).toBe('/kb/kb-1?doc=doc-1');
  });

  it('无法定位知识库或文档时退回知识库列表', () => {
    expect(buildCitationHref(null, { documentId: 'doc-1' })).toBe('/kb');
    expect(buildCitationHref('kb-1', {})).toBe('/kb');
    expect(buildCitationHref(undefined, { documentId: null })).toBe('/kb');
  });
});

describe('groupSourcesByDoc', () => {
  const src = (filename: string, chunkId: string, documentId?: string): SourceRef =>
    ({
      chunkId,
      ...(documentId !== undefined ? { documentId } : {}),
      knowledgeBaseId: 'kb-1',
      filename,
      score: 0.9,
      snippet: '',
      startOffset: null,
      endOffset: null,
      docCreatedAt: null,
    }) as SourceRef;

  it('同文档多分块聚成一组，编号保留全局 1-based 顺序', () => {
    const groups = groupSourcesByDoc([
      src('报销.md', 'c1', 'd1'),
      src('手册.md', 'c2', 'd2'),
      src('报销.md', 'c3', 'd1'),
    ]);
    expect(groups).toHaveLength(2);
    expect(groups[0].filename).toBe('报销.md');
    expect(groups[0].refs.map((r) => r.n)).toEqual([1, 3]);
    expect(groups[1].filename).toBe('手册.md');
    expect(groups[1].refs.map((r) => r.n)).toEqual([2]);
  });

  it('缺 documentId 时按文件名聚合', () => {
    const groups = groupSourcesByDoc([src('同名.md', 'c1'), src('同名.md', 'c2')]);
    expect(groups).toHaveLength(1);
    expect(groups[0].refs.map((r) => r.n)).toEqual([1, 2]);
  });

  it('空输入返回空数组', () => {
    expect(groupSourcesByDoc([])).toEqual([]);
  });
});
