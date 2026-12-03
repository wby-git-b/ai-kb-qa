export const DEFAULT_TOOL_RESULT_MAX_CHARS = 8000;
export const DEFAULT_TURN_BUDGET_CHARS = 30000;

/**
 * 工具结果预算（借鉴 agent harness 的 tool-result spill 思路）：
 * 单条结果限长 + 单轮工具结果总量限长，超出即截断并显式标注，
 * 避免多轮检索/读文档把上下文撑爆导致生成质量劣化。
 */
export class ToolResultBudget {
  private used = 0;

  constructor(private readonly maxTotalChars: number = DEFAULT_TURN_BUDGET_CHARS) {}

  get usedChars(): number {
    return this.used;
  }

  get exhausted(): boolean {
    return this.used >= this.maxTotalChars;
  }

  /** 计入预算并按需截断；返回可放进工具结果的文本（含截断标注） */
  charge(text: string, maxItemChars: number = DEFAULT_TOOL_RESULT_MAX_CHARS): string {
    const remainingTotal = Math.max(0, this.maxTotalChars - this.used);
    const limit = Math.min(maxItemChars, remainingTotal);
    if (limit <= 0) {
      return '（本轮工具结果预算已用完，内容略）';
    }
    if (text.length <= limit) {
      this.used += text.length;
      return text;
    }
    this.used += limit;
    return `${text.slice(0, limit)}…（已截断，原文 ${text.length} 字）`;
  }
}
