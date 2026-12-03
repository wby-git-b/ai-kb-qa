import { describe, expect, it } from 'vitest';
import { ToolResultBudget } from '@ai-kb/core';

describe('ToolResultBudget', () => {
  it('单条内容未超限时原样返回并计入用量', () => {
    const budget = new ToolResultBudget(1000);
    expect(budget.charge('abc', 100)).toBe('abc');
    expect(budget.usedChars).toBe(3);
  });

  it('单条超过 item 上限时截断并标注原文长度', () => {
    const budget = new ToolResultBudget(1000);
    const out = budget.charge('x'.repeat(50), 10);
    expect(out.startsWith('x'.repeat(10))).toBe(true);
    expect(out).toContain('已截断');
    expect(out).toContain('50');
  });

  it('跨多条累计达到总量上限后不再透出内容', () => {
    const budget = new ToolResultBudget(30);
    expect(budget.charge('a'.repeat(20), 20)).toBe('a'.repeat(20));
    expect(budget.exhausted).toBe(false);
    expect(budget.charge('b'.repeat(15), 20)).toContain('已截断');
    expect(budget.exhausted).toBe(true);
    expect(budget.charge('c', 10)).toContain('预算已用完');
    expect(budget.usedChars).toBe(30);
  });
});
