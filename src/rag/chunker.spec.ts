import { chunkText } from './chunker';

describe('chunkText', () => {
  it('空文本返回空数组', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n ')).toEqual([]);
  });

  it('短文本单块返回（含 CRLF 归一化）', () => {
    expect(chunkText('a\r\nb')).toEqual(['a\nb']);
  });

  it('定长滑窗：size=1000 overlap=200 时步进 800', () => {
    const text = 'x'.repeat(2500);
    const chunks = chunkText(text, 1000, 200);
    expect(chunks).toHaveLength(3);
    expect(chunks.map((c) => c.length)).toEqual([1000, 1000, 900]);
    // 滑窗重叠：第二块起点 = 800
    expect(chunks[1][0]).toBe(chunks[0][800]);
  });

  it('恰好整除边界不产生空块', () => {
    const chunks = chunkText('x'.repeat(1000), 1000, 200);
    expect(chunks).toEqual(['x'.repeat(1000)]);
    const chunks2 = chunkText('x'.repeat(1800), 1000, 200);
    expect(chunks2.every((c) => c.length > 0)).toBe(true);
  });

  it('中文文本按字符分块', () => {
    const text = '知'.repeat(2100);
    const chunks = chunkText(text, 1000, 200);
    expect(chunks[0]).toHaveLength(1000);
    expect(chunks.length).toBeGreaterThan(1);
  });
});
