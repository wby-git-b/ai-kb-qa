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

  it('结构感知：窗口边界落在句读后，不切断句子', () => {
    // 两句各 ~40 字，共 ~80 字；size=60 时若硬切会把第二句腰斩
    const s1 = '报销单须在每月二十五日之前提交，逾期将顺延至下一个月处理。';
    const s2 = '金额超过五千元需要部门总监审批通过之后才能付款。';
    const text = s1 + s2;
    const chunks = chunkText(text, 60, 10);
    // 第一块要么完整含 s1，要么在句号处收口——不允许包含 s1 的半截
    const first = chunks[0].text;
    expect(first.endsWith('。')).toBe(true);
    expect(text.slice(chunks[0].start, chunks[0].end)).toBe(chunks[0].text);
  });

  it('结构感知：长文本仍覆盖原文（无丢字），偏移量可还原', () => {
    const text = Array.from({ length: 30 }, (_, i) => `第${i}条：这里是一句完整的制度条款内容。`).join('\n');
    const chunks = chunkText(text, 100, 20);
    for (const chunk of chunks) {
      expect(text.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
    // 拼接去重后能覆盖全部非空白字符
    const covered = new Set<number>();
    for (const c of chunks) {
      for (let i = c.start; i < c.end; i++) covered.add(i);
    }
    for (let i = 0; i < text.length; i++) {
      if (text[i].trim()) expect(covered.has(i)).toBe(true);
    }
  });

  it('结构感知：标题行不被拦腰切断', () => {
    const title = '# 报销制度';
    const text = `${title}\n\n${'内容段落，用于分块。'.repeat(40)}`;
    const chunks = chunkText(text, 80, 20);
    for (const chunk of chunks) {
      expect(text.slice(chunk.start, chunk.end)).toBe(chunk.text);
    }
    // 标题整串要完整出现在某一块里；任何一块都不以标题的真后缀开头（= 被切成半截）
    expect(chunks.some((c) => c.text.includes(title))).toBe(true);
    for (const chunk of chunks) {
      for (let i = 1; i < title.length; i++) {
        expect(chunk.text.startsWith(title.slice(i))).toBe(false);
      }
    }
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
