import { describe, expect, it } from 'vitest';
import { SourceRefCollector, type RetrievedChunk } from '@ai-kb/core';

const chunk = (id: string, content = '内容'): RetrievedChunk => ({
  chunkId: id,
  documentId: `doc-${id}`,
  filename: `${id}.md`,
  chunkIndex: 0,
  content,
  score: 0.81234,
  startOffset: 0,
  endOffset: content.length,
});

describe('SourceRefCollector', () => {
  it('保留知识库 ID，供全库检索时的引用回跳定位', () => {
    const c = new SourceRefCollector();
    const [numbered] = c.push([{ ...chunk('a'), knowledgeBaseId: 'kb-1' }]);
    expect(numbered.ref.knowledgeBaseId).toBe('kb-1');
  });

  it('分块缺少知识库 ID 时退化为 null，不抛错', () => {
    const c = new SourceRefCollector();
    const [numbered] = c.push([chunk('a')]);
    expect(numbered.ref.knowledgeBaseId).toBeNull();
  });

  it('首次检索按顺序从 1 开始编号', () => {
    const c = new SourceRefCollector();
    const numbered = c.push([chunk('a'), chunk('b')]);

    expect(numbered.map((n) => n.n)).toEqual([1, 2]);
    expect(numbered[0].ref.filename).toBe('a.md');
    expect(c.size).toBe(2);
  });

  it('多次检索编号连续递增', () => {
    const c = new SourceRefCollector();
    c.push([chunk('a')]);
    const second = c.push([chunk('b')]);

    expect(second[0].n).toBe(2);
    expect([...c.all].map((s) => s.chunkId)).toEqual(['a', 'b']);
  });

  it('同一分块重复命中时去重，并返回首次的编号', () => {
    const c = new SourceRefCollector();
    c.push([chunk('a'), chunk('b')]);
    const repeat = c.push([chunk('b'), chunk('c')]);

    expect(repeat.map((r) => r.n)).toEqual([2, 3]);
    expect(c.size).toBe(3);
    expect([...c.all].map((s) => s.chunkId)).toEqual(['a', 'b', 'c']);
  });

  it('编号始终能定位到 all[n-1]', () => {
    const c = new SourceRefCollector();
    c.push([chunk('a'), chunk('b')]);
    const numbered = c.push([chunk('b'), chunk('c'), chunk('a')]);

    for (const { ref, n } of numbered) {
      expect(c.all[n - 1]).toBe(ref);
    }
  });

  it('score 保留 4 位小数，snippet 截断 120 字', () => {
    const c = new SourceRefCollector();
    const [only] = c.push([chunk('a', 'x'.repeat(500))]);

    expect(only.ref.score).toBe(0.8123);
    expect(only.ref.snippet).toHaveLength(120);
  });

  it('空结果不产生引用', () => {
    const c = new SourceRefCollector();
    expect(c.push([])).toEqual([]);
    expect(c.size).toBe(0);
  });
});
