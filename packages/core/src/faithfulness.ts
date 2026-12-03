/**
 * 回答忠实度（离线确定性部分）：
 * 把回答按句拆开，取每句标注的引用编号【n】，
 * 计算该句与第 n 条资料的字符 2-gram 重叠度——
 * 重叠高 = 论断能在资料中找到词面依据（grounded），低 = 存在编造/张冠李戴风险。
 *
 * 这是「词面忠实度」，不替代 LLM 语义评审（后者在 web/scripts 里，需要真实 Key）；
 * 它的价值是离线可重复、进 CI 兜底，任何一次回答都能立刻算。
 */

export interface CitedSource {
  filename: string;
  content: string;
}

export interface CitationCheck {
  /** 引用编号【n】 */
  n: number;
  /** 承载引用的句子 */
  sentence: string;
  /** 与被引资料的 2-gram 重叠度（0~1） */
  overlap: number;
  /** 是否达到 grounded 阈值 */
  grounded: boolean;
  /** 被引资料是否存在（编号越界视为不忠实） */
  sourceExists: boolean;
}

export interface FaithfulnessResult {
  /** 回答中标注的引用总数 */
  total: number;
  /** 有词面依据的引用数 */
  grounded: number;
  /** grounded / total；无引用时为 1（无编造风险可言） */
  score: number;
  checks: CitationCheck[];
}

/** 默认 grounded 阈值：句子的 2-gram 有 20% 能在资料中找到即认为有词面依据 */
export const DEFAULT_GROUND_THRESHOLD = 0.2;

const SENTENCE_SPLIT_RE = /[^。！？!?\n；;]+[。！？!?\n；;]?(?:\s*【\d+】)*/g;
const CITE_RE = /【(\d+)】/g;
const CITE_ONLY_RE = /^(?:【\d+】)+$/;

/**
 * 按中英文句末标点与换行拆句（保留分隔符，便于还原展示）。
 * 句末引用角标「……。【1】」归属其所在句；独立成行的纯角标归并到上一句。
 */
export function splitSentences(text: string): string[] {
  const raw = (text.match(SENTENCE_SPLIT_RE) ?? [])
    .map((s) => s.trim())
    .filter((s) => s.length > 0);

  const out: string[] = [];
  for (const fragment of raw) {
    if (CITE_ONLY_RE.test(fragment) && out.length > 0) {
      out[out.length - 1] += fragment;
    } else {
      out.push(fragment);
    }
  }
  return out;
}

/** 句中的全部引用编号（去重保序） */
export function citationsIn(sentence: string): number[] {
  const out: number[] = [];
  for (const match of sentence.matchAll(CITE_RE)) {
    const n = Number(match[1]);
    if (!out.includes(n)) out.push(n);
  }
  return out;
}

function bigrams(text: string): Set<string> {
  const normalized = text.replace(/\s+/g, '');
  const set = new Set<string>();
  for (let i = 0; i < normalized.length - 1; i++) {
    set.add(normalized.slice(i, i + 2));
  }
  return set;
}

/**
 * 字符 2-gram 覆盖率（overlap coefficient：交集 / 较小集合）。
 * 语义是「短文本的词面有多少能在长文本里找到」——句子是否被资料包含，
 * 而不是两段文本的整体相似度（后者会被资料长度稀释）。
 * 越界输入返回 0。
 */
export function lexicalOverlap(a: string, b: string): number {
  const ga = bigrams(a);
  const gb = bigrams(b);
  if (ga.size === 0 || gb.size === 0) return 0;
  let shared = 0;
  for (const gram of ga) {
    if (gb.has(gram)) shared += 1;
  }
  return shared / Math.min(ga.size, gb.size);
}

/**
 * 逐句核对回答里的每个【n】：句子是否有词面依据落在 sources[n-1] 上。
 * sources 的顺序必须与回答编号一致（即 prompt 中的资料顺序）。
 */
export function scoreFaithfulness(
  answer: string,
  sources: CitedSource[],
  threshold = DEFAULT_GROUND_THRESHOLD,
): FaithfulnessResult {
  const checks: CitationCheck[] = [];

  for (const sentence of splitSentences(answer)) {
    for (const n of citationsIn(sentence)) {
      const source = sources[n - 1];
      const sourceExists = source !== undefined;
      const overlap = sourceExists ? lexicalOverlap(sentence, source.content) : 0;
      checks.push({
        n,
        sentence,
        overlap,
        grounded: sourceExists && overlap >= threshold,
        sourceExists,
      });
    }
  }

  const total = checks.length;
  const grounded = checks.filter((c) => c.grounded).length;
  return {
    total,
    grounded,
    score: total === 0 ? 1 : grounded / total,
    checks,
  };
}
