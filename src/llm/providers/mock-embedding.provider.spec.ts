import { MockEmbeddingProvider } from './mock-embedding.provider';

describe('MockEmbeddingProvider', () => {
  const provider = new MockEmbeddingProvider(1536);

  it('确定性：同文本两次结果完全一致', async () => {
    const [a] = await provider.embed(['知识库问答系统']);
    const [b] = await provider.embed(['知识库问答系统']);
    expect(a).toEqual(b);
  });

  it('维数恒 1536 且 L2 归一化', async () => {
    const [vec] = await provider.embed(['hello world 你好世界']);
    expect(vec).toHaveLength(1536);
    const norm = Math.sqrt(vec.reduce((s, v) => s + v * v, 0));
    expect(norm).toBeCloseTo(1, 5);
  });

  it('语义相近的文本（共享字词）余弦相似度高于无关文本', async () => {
    const [a, b, c] = await provider.embed([
      '向量数据库用于语义检索',
      '向量数据库支持语义搜索',
      '今天天气非常晴朗出门散步',
    ]);
    const dot = (x: number[], y: number[]) =>
      x.reduce((s, v, i) => s + v * y[i], 0);
    expect(dot(a, b)).toBeGreaterThan(dot(a, c));
  });

  it('空文本返回零向量', async () => {
    const [vec] = await provider.embed(['']);
    expect(vec.every((v) => v === 0)).toBe(true);
  });
});
