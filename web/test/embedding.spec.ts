import { describe, expect, it } from 'vitest';
import { cosineSimilarity, mockEmbed, mockEmbedOne } from '@ai-kb/core';

describe('mockEmbed', () => {
  it('同文本产生完全相同的向量（确定性）', () => {
    const [a] = mockEmbed(['报销单需要发票'], 1536);
    const [b] = mockEmbed(['报销单需要发票'], 1536);
    expect(a).toEqual(b);
  });

  it('维度与请求一致', () => {
    expect(mockEmbedOne('abc', 256)).toHaveLength(256);
    expect(mockEmbed(['a', 'b'], 1536).map((v) => v.length)).toEqual([1536, 1536]);
  });

  it('向量已 L2 归一化', () => {
    const vec = mockEmbedOne('知识库问答系统', 1536);
    const norm = Math.sqrt(vec.reduce((sum, v) => sum + v * v, 0));
    expect(norm).toBeCloseTo(1, 6);
  });

  it('共享字词的文本相似度更高', () => {
    const base = mockEmbedOne('报销单最晚什么时候提交', 1536);
    const related = mockEmbedOne('报销单提交时间', 1536);
    const unrelated = mockEmbedOne('显示器键盘通过资产系统领用', 1536);
    expect(cosineSimilarity(base, related)).toBeGreaterThan(
      cosineSimilarity(base, unrelated),
    );
  });

  it('空文本返回零向量而不是 NaN', () => {
    expect(mockEmbedOne('', 1536).every((v) => v === 0)).toBe(true);
  });
});

describe('cosineSimilarity', () => {
  it('维度不一致时抛错', () => {
    expect(() => cosineSimilarity([1, 2], [1])).toThrow();
  });

  it('相同向量为 1', () => {
    expect(cosineSimilarity([1, 0], [1, 0])).toBeCloseTo(1);
  });
});
