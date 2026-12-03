import { describe, expect, it } from 'vitest';
import { parseVerdict } from '../scripts/lib/llm-judge';

describe('parseVerdict', () => {
  it('解析纯 JSON 输出', () => {
    expect(parseVerdict('{"score": 2, "issues": []}')).toEqual({ score: 2, issues: [] });
  });

  it('容忍 markdown 围栏与前后废话', () => {
    const fenced = '评审结果如下：\n```json\n{"score": 1, "issues": ["引用2错位"]}\n```\n以上。';
    expect(parseVerdict(fenced)).toEqual({ score: 1, issues: ['引用2错位'] });

    const braced = '好的，结果是 {"score": 0, "issues": ["编造了审批流程"]} 希望有帮助';
    expect(parseVerdict(braced)).toEqual({ score: 0, issues: ['编造了审批流程'] });
  });

  it('非法输出返回 null（评审降级跳过）', () => {
    expect(parseVerdict('我不知道怎么评')).toBeNull();
    expect(parseVerdict('{"score": 5, "issues": []}')).toBeNull(); // 越界分值
    expect(parseVerdict('{"score": 2}')).toBeNull(); // 缺 issues
    expect(parseVerdict('')).toBeNull();
  });
});
