import { describe, expect, it } from 'vitest';
import { escapeLike, extractSearchTerms, fuseRrf } from '@ai-kb/core';

describe('extractSearchTerms', () => {
  it('引号短语权重最高且排最前', () => {
    const terms = extractSearchTerms('「报销制度」里有哪些流程');
    expect(terms[0]).toEqual({ text: '报销制度', weight: 3 });
  });

  it('英文数字 token 入词（编号是向量检索盲区）', () => {
    const terms = extractSearchTerms('WF-2024 报销单怎么填');
    expect(terms.some((t) => t.text === 'WF-2024')).toBe(true);
  });

  it('中文按疑问词切段：切出语义段而不是整句', () => {
    const terms = extractSearchTerms('报销单最晚什么时候提交？');
    const texts = terms.map((t) => t.text);
    expect(texts).toContain('报销单最晚');
    expect(texts).toContain('提交');
    // 疑问词本身不进检索
    expect(texts).not.toContain('什么');
  });

  it('长词段附带二元组钩子', () => {
    const terms = extractSearchTerms('报销单最晚什么时候提交？');
    const texts = terms.map((t) => t.text);
    expect(texts).toContain('报销'); // 来自"报销单最晚"的二元组
  });

  it('高权重优先：maxTerms 截断不丢引号/编号', () => {
    const terms = extractSearchTerms('「差旅住宿」标准 WF-2024 报销单提交流程说明表格下载', 3);
    expect(terms[0].weight).toBe(3);
    expect(terms.some((t) => t.text === 'WF-2024')).toBe(true);
  });

  it('空查询返回空数组', () => {
    expect(extractSearchTerms('？？')).toEqual([]);
  });
});

describe('fuseRrf', () => {
  it('两路都命中的排名更靠前', () => {
    const scores = fuseRrf([
      ['a', 'b', 'c'],
      ['a', 'c', 'd'],
    ]);
    expect(scores.get('a')).toBeGreaterThan(scores.get('c')!);
    expect(scores.get('c')).toBeGreaterThan(scores.get('b')!);
  });

  it('单路排名按 1/(k+rank) 衰减', () => {
    const scores = fuseRrf([['x', 'y']]);
    expect(scores.get('x')).toBeCloseTo(1 / 61);
    expect(scores.get('y')).toBeCloseTo(1 / 62);
  });
});

describe('escapeLike', () => {
  it('转义 % _ 与反斜杠', () => {
    expect(escapeLike('100%_a\\b')).toBe('100\\%\\_a\\\\b');
  });
});
