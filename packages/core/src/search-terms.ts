/**
 * 混合检索的查询侧纯逻辑：从问题里抽有区分度的检索词 + RRF 融合排序。
 * 纯向量对精确词（编号 / 数字 / 专有名词）天然偏弱，关键词通道补召回，
 * 两边结果用 Reciprocal Rank Fusion 合并，不引入外部检索依赖。
 */

export interface SearchTerm {
  /** ILIKE 子串模式（已去引号等包装） */
  text: string;
  /** 权重：精确短语/编号 > 完整中文词段 > 中文二元组 */
  weight: number;
}

/** 疑问/虚词片段：作为切分边界，本身不进检索词 */
const STOP_PHRASES = /什么|怎么|怎样|如何|哪些|多少|何时|为何|是不是|有没有|请问|一下|这个|那个|是否|能否|可以|还是|或者|以及|并且|但是|因为|所以|如果|的话|请问|告诉|解释|说说|讲讲/;

/** 常见虚词二元组：进检索只会拉进噪声 */
const STOP_BIGRAMS = new Set([
  '什么', '怎么', '怎样', '哪些', '多少', '何时', '为何', '请问', '一下', '这个', '那个',
  '是否', '能否', '可以', '还是', '或者', '以及', '并且', '但是', '因为', '所以', '如果',
  '的', '了', '是', '在', '和', '与', '或', '及', '就', '都', '很', '呢', '吗', '吧', '被', '把',
]);

/** 转义 SQL ILIKE 模式里的通配符（% _ \），避免用户输入变成模式语法 */
export function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (m) => `\\${m}`);
}

/**
 * 从查询里抽检索词：
 * 1. 引号短语（权重 3）——用户显式要精确匹配
 * 2. 英文/数字 token（权重 2）——编号、金额、型号，向量检索的盲区
 * 3. 中文：先按疑问词切出语义段（≤6 字直接用，权重 2）；段仍过长再切二元组（权重 1）
 */
export function extractSearchTerms(query: string, maxTerms = 10): SearchTerm[] {
  const terms: SearchTerm[] = [];
  const seen = new Set<string>();
  const push = (text: string, weight: number) => {
    const t = text.trim();
    if (t.length < 2 || seen.has(t)) return;
    seen.add(t);
    terms.push({ text: t, weight });
  };

  for (const m of query.matchAll(/["'「『]([^"'」』]{2,30})["'」』]/g)) {
    push(m[1], 3);
  }
  for (const m of query.matchAll(/[A-Za-z0-9][A-Za-z0-9._%-]*/g)) {
    if (m[0].length >= 2) push(m[0], 2);
  }

  // 去掉引号段（已单独入词），按非中文非字母数字切出中文连续段
  const withoutQuotes = query.replace(/["'「『][^"'」』]*["'」』]/g, ' ');
  for (const m of withoutQuotes.matchAll(/[一-龥]{2,}/g)) {
    for (const seg of m[0].split(STOP_PHRASES)) {
      const s = seg.trim();
      if (s.length < 2) continue;
      if (s.length <= 6) {
        push(s, 2);
        // 长词段同时补二元组：整段是子串才能命中，"报销单最晚"匹配不到"报销单须在…"，
        // 二元组"报销/提交"才是真正的召回钩子
        if (s.length >= 4) {
          for (let i = 0; i < s.length - 1; i++) {
            const bigram = s.slice(i, i + 2);
            if (!STOP_BIGRAMS.has(bigram)) push(bigram, 1);
          }
        }
        continue;
      }
      for (let i = 0; i < s.length - 1; i++) {
        const bigram = s.slice(i, i + 2);
        if (!STOP_BIGRAMS.has(bigram)) push(bigram, 1);
      }
    }
  }

  // 高权重优先（引号短语/编号 > 中文词段 > 二元组），保证 maxTerms 截断不丢硬信号
  terms.sort((a, b) => b.weight - a.weight);
  return terms.slice(0, maxTerms);
}

/**
 * Reciprocal Rank Fusion：多路排序按 1/(k+rank) 累加。
 * 同一文档出现在多路时得分叠加——精确命中且语义相近的自然排前。
 */
export function fuseRrf(rankings: string[][], k = 60): Map<string, number> {
  const scores = new Map<string, number>();
  for (const ranking of rankings) {
    ranking.forEach((id, i) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + i + 1));
    });
  }
  return scores;
}
