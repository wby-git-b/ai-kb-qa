import { describe, expect, it } from 'vitest';
import {
  citationsIn,
  lexicalOverlap,
  scoreFaithfulness,
  splitSentences,
  type CitedSource,
} from '@ai-kb/core';

const SOURCES: CitedSource[] = [
  {
    filename: '报销制度.md',
    content: '报销单须在每月 25 日前提交，逾期顺延至下月处理。金额超过 5000 元需部门总监审批。',
  },
  {
    filename: '设备领用.md',
    content: '电脑由设备组在入职当日发放，显示器按需申领。',
  },
];

describe('splitSentences / citationsIn', () => {
  it('按句末标点与换行拆句', () => {
    expect(splitSentences('第一句。第二句！\n第三句')).toEqual(['第一句。', '第二句！', '第三句']);
  });

  it('句末引用角标归属所在句（含独立成行的角标）', () => {
    expect(splitSentences('第一句。【1】\n第二句。【2】')).toEqual(['第一句。【1】', '第二句。【2】']);
    // 角标换行跟在句末时仍属同一句（不被拆成独立碎片）
    const folded = splitSentences('第一句。\n【1】');
    expect(folded).toHaveLength(1);
    expect(citationsIn(folded[0])).toEqual([1]);
  });

  it('提取句中全部引用编号（去重保序）', () => {
    expect(citationsIn('依据【1】与【3】，结论如上【1】。')).toEqual([1, 3]);
    expect(citationsIn('无引用')).toEqual([]);
  });
});

describe('lexicalOverlap', () => {
  it('子串重叠度显著高于无关文本', () => {
    const verbatim = lexicalOverlap('报销单须在每月 25 日前提交。', SOURCES[0].content);
    const unrelated = lexicalOverlap('火星基地的供暖标准是 26 摄氏度。', SOURCES[0].content);
    expect(verbatim).toBeGreaterThan(0.2);
    expect(unrelated).toBeLessThan(0.1);
    expect(verbatim).toBeGreaterThan(unrelated);
  });

  it('空输入返回 0', () => {
    expect(lexicalOverlap('', 'abc')).toBe(0);
    expect(lexicalOverlap('abc', '')).toBe(0);
  });
});

describe('scoreFaithfulness', () => {
  it('忠实回答（引用内容有词面依据）得 1', () => {
    const answer = '报销单须在每月 25 日前提交，逾期顺延处理。【1】\n电脑由设备组在入职当日发放。【2】';
    const result = scoreFaithfulness(answer, SOURCES);
    expect(result.total).toBe(2);
    expect(result.grounded).toBe(2);
    expect(result.score).toBe(1);
  });

  it('张冠李戴：引用编号指向的资料没有该论断 → 不忠实', () => {
    // 第 2 句论断来自资料 1，却标成【2】（设备领用）
    const answer = '报销单须在每月 25 日前提交。【2】';
    const result = scoreFaithfulness(answer, SOURCES);
    expect(result.checks[0].grounded).toBe(false);
    expect(result.score).toBe(0);
  });

  it('编造内容（与任何资料都无关）→ 不忠实', () => {
    const answer = '所有报销均需 CEO 签字批准，全球通用。【1】';
    const result = scoreFaithfulness(answer, SOURCES);
    expect(result.checks[0].grounded).toBe(false);
    expect(result.checks[0].sourceExists).toBe(true);
  });

  it('引用编号越界视为不忠实', () => {
    const result = scoreFaithfulness('报销单须在每月 25 日前提交。【9】', SOURCES);
    expect(result.checks[0].sourceExists).toBe(false);
    expect(result.score).toBe(0);
  });

  it('无引用的回答 score 为 1（无编造风险可言），且不误报', () => {
    const result = scoreFaithfulness('知识库中没有找到相关资料。', SOURCES);
    expect(result.total).toBe(0);
    expect(result.score).toBe(1);
  });

  it('混合情形按比例计分', () => {
    const answer = '报销单须在每月 25 日前提交。【1】\n报销需 CEO 签字，全球统一。【2】';
    const result = scoreFaithfulness(answer, SOURCES);
    expect(result.total).toBe(2);
    expect(result.grounded).toBe(1);
    expect(result.score).toBe(0.5);
  });
});
