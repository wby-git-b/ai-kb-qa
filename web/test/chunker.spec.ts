import { describe, expect, it } from 'vitest';
import { chunkText, normalizeText } from '@ai-kb/core';

describe('chunkText', () => {
  it('空文本返回空数组', () => {
    expect(chunkText('')).toEqual([]);
    expect(chunkText('   \n ')).toEqual([]);
  });

  it('短文本单块返回（CRLF 归一化）', () => {
    expect(chunkText('a\r\nb')).toEqual([{ text: 'a\nb', start: 0, end: 3 }]);
  });

  it('定长滑窗：size=1000 overlap=200 时步进 800', () => {
    const chunks = chunkText('x'.repeat(2500), 1000, 200);
    expect(chunks.map((c) => c.text.length)).toEqual([1000, 1000, 900]);
    expect(chunks[1].start).toBe(800);
    expect(chunks[2].start).toBe(1600);
  });

  it('偏移量能还原原文（引用溯源基础）', () => {
    const text = '知'.repeat(2100);
    const chunks = chunkText(text, 1000, 200);
    for (const chunk of chunks) {
      expect(text.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
  });

  it('overlap 非法时安全降级，不产生死循环', () => {
    const chunks = chunkText('x'.repeat(3000), 1000, 1000);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks.every((c) => c.text.length > 0)).toBe(true);
  });
});

describe('normalizeText', () => {
  it('去 BOM 与 CRLF，并 trim', () => {
    expect(normalizeText('\uFEFFa\r\nb\n')).toBe('a\nb');
  });

  it('Buffer 与 string 结果一致', () => {
    expect(normalizeText(Buffer.from('a\r\nb'))).toBe(normalizeText('a\r\nb'));
  });
});
