import { describe, expect, it } from 'vitest';
import { buildCitationHref } from '../lib/citation';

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
