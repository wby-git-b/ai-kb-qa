import { buildChatMessages, RetrievedChunk } from './prompt-builder';

const makeChunk = (i: number, content: string): RetrievedChunk => ({
  chunkId: `c${i}`,
  documentId: `d${i}`,
  filename: `doc${i}.md`,
  chunkIndex: i,
  content,
  score: 0.9,
});

describe('buildChatMessages', () => {
  it('system 含编号资料块，问题在最后', () => {
    const messages = buildChatMessages('如何入库？', [
      makeChunk(0, '内容A'),
      makeChunk(1, '内容B'),
    ]);
    expect(messages[0].role).toBe('system');
    expect(messages[0].content).toContain('【1】《doc0.md》#0\n内容A');
    expect(messages[0].content).toContain('【2】《doc1.md》#1\n内容B');
    expect(messages[messages.length - 1]).toEqual({
      role: 'user',
      content: '如何入库？',
    });
  });

  it('无检索结果时资料区为（无）', () => {
    const messages = buildChatMessages('问题', []);
    expect(messages[0].content).toContain('【参考资料】\n（无）');
  });

  it('资料总长超限时按序截断', () => {
    const big = makeChunk(0, 'x'.repeat(7000));
    const second = makeChunk(1, '第二个分块');
    const messages = buildChatMessages('q', [big, second]);
    expect(messages[0].content).toContain('doc0.md');
    expect(messages[0].content).not.toContain('doc1.md');
  });

  it('历史消息最多保留最近 6 条且问题在末尾', () => {
    const history = Array.from({ length: 8 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `h${i}`,
    }));
    const messages = buildChatMessages('q', [], history);
    // 1 system + 6 history + 1 user
    expect(messages).toHaveLength(8);
    expect(messages[1].content).toBe('h2');
    expect(messages[6].content).toBe('h7');
    expect(messages[7].content).toBe('q');
  });
});
