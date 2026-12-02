import { MockLLMProvider } from './mock-llm.provider';

const SYSTEM_WITH_SOURCES = [
  '你是企业知识库问答助手。',
  '',
  '【参考资料】',
  '【1】《guide.md》#0',
  '分块是把长文档切成小段。每块带向量。',
  '【2】《faq.md》#3',
  '上传文档仅支持 txt 和 md 格式。',
].join('\n');

describe('MockLLMProvider', () => {
  const provider = new MockLLMProvider(0);

  async function collect(iterable: AsyncIterable<string>): Promise<string> {
    let out = '';
    for await (const t of iterable) {
      out += t;
    }
    return out;
  }

  it('流式产出与完整回答一致，且引用了资料与问题', async () => {
    const tokens: string[] = [];
    for await (const t of provider.chatStream([
      { role: 'system', content: SYSTEM_WITH_SOURCES },
      { role: 'user', content: '什么是分块？' },
    ])) {
      tokens.push(t);
    }
    const answer = tokens.join('');
    expect(tokens.length).toBeGreaterThan(1);
    expect(answer).toContain('什么是分块？');
    expect(answer).toContain('《guide.md》');
    expect(answer).toContain('《faq.md》');
  });

  it('无资料时明确说明未找到', async () => {
    const answer = await collect(
      provider.chatStream([
        { role: 'system', content: '【参考资料】\n（无）' },
        { role: 'user', content: '随便问' },
      ]),
    );
    expect(answer).toContain('没有找到');
  });

  it('AbortSignal 提前中止时不再产出', async () => {
    const controller = new AbortController();
    controller.abort();
    const tokens: string[] = [];
    for await (const t of provider.chatStream(
      [{ role: 'user', content: 'q' }],
      { signal: controller.signal },
    )) {
      tokens.push(t);
    }
    expect(tokens).toHaveLength(0);
  });
});
