import { describe, expect, it } from 'vitest';
import {
  buildRewriteMessages,
  heuristicStandaloneQuery,
  needsRewrite,
  type ChatTurn,
} from '@ai-kb/core';

const HIST: ChatTurn[] = [
  { role: 'user', content: '报销单最晚什么时候提交？' },
  { role: 'assistant', content: '报销单须在每月 25 日前提交【1】。' },
];

describe('needsRewrite', () => {
  it('无历史不改写', () => {
    expect(needsRewrite('报销单什么时候提交？', [])).toBe(false);
  });

  it('有历史 + 指代追问需要改写', () => {
    expect(needsRewrite('那第二种呢？', HIST)).toBe(true);
    expect(needsRewrite('它适用哪些部门？', HIST)).toBe(true);
  });

  it('有历史但问题自带完整上下文（长且无指代）不改写', () => {
    const q = '2024 年差旅住宿报销标准是每人每天多少元，超标部分怎么处理？';
    expect(needsRewrite(q, HIST)).toBe(false);
  });

  it('历史里没有用户轮不改写', () => {
    expect(needsRewrite('那第二种呢？', [{ role: 'assistant', content: '你好' }])).toBe(false);
  });
});

describe('heuristicStandaloneQuery', () => {
  it('拼上最近一次用户提问，当前问题在后', () => {
    expect(heuristicStandaloneQuery('那第二种呢？', HIST)).toBe(
      '报销单最晚什么时候提交 那第二种呢？',
    );
  });

  it('无历史时原样返回', () => {
    expect(heuristicStandaloneQuery('报销制度？', [])).toBe('报销制度？');
  });

  it('超长拼接截断到 200 字符', () => {
    const hist: ChatTurn[] = [{ role: 'user', content: '问'.repeat(300) }];
    const out = heuristicStandaloneQuery('还有呢？', hist);
    expect(out.length).toBeLessThanOrEqual(200);
  });
});

describe('buildRewriteMessages', () => {
  it('包含历史与最后一条问题，要求只输出查询', () => {
    const msg = buildRewriteMessages('那第二种呢？', HIST);
    expect(msg.content).toContain('报销单最晚什么时候提交？');
    expect(msg.content).toContain('那第二种呢？');
    expect(msg.content).toContain('只输出改写后的查询本身');
  });
});
