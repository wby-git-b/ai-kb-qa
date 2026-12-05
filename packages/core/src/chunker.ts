import type { ChunkBlock } from './types';

export const DEFAULT_CHUNK_SIZE = 1000;
export const DEFAULT_CHUNK_OVERLAP = 200;

/** 句读/行边界：窗口收口与下一窗起点都尽量落在这些位置之后 */
const SENTENCE_END = /[。！？；\n]/g;

/**
 * 定长滑窗分块（含字符偏移量，供引用溯源跳转）。
 * - 中文按字符友好，size/overlap 以字符为单位
 * - 窗口边界优先落在句读/换行后，避免拦腰切断句子与 Markdown 标题行；
 *   实在没有边界（长串无标点）才硬切——无结构文本行为与经典滑窗一致
 * - 每块 trim 后记录其在归一化原文中的真实区间
 * - 空文本返回空数组
 */
export function chunkText(
  text: string,
  size: number = DEFAULT_CHUNK_SIZE,
  overlap: number = DEFAULT_CHUNK_OVERLAP,
): ChunkBlock[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) return [];

  const safeSize = Math.max(1, Math.floor(size));
  const safeOverlap = Math.min(Math.max(0, Math.floor(overlap)), safeSize - 1);

  if (normalized.length <= safeSize) {
    return [{ text: normalized, start: 0, end: normalized.length }];
  }

  // 预扫描所有边界位置（每个句读/换行字符之后的下标）
  const boundaries = collectBoundaries(normalized);

  const chunks: ChunkBlock[] = [];
  let start = 0;
  while (start < normalized.length) {
    let end = Math.min(start + safeSize, normalized.length);
    // 窗口末尾回退到边界：优先不切断句子/标题行
    if (end < normalized.length) {
      const snapped = lastBoundaryAtOrBefore(boundaries, start + Math.floor(safeSize * 0.6), end);
      if (snapped !== null && snapped > start) end = snapped;
    }

    const raw = normalized.slice(start, end);
    const trimmed = raw.trim();
    if (trimmed) {
      const padLeft = raw.length - raw.trimStart().length;
      chunks.push({
        text: trimmed,
        start: start + padLeft,
        end: start + padLeft + trimmed.length,
      });
    }
    if (end >= normalized.length) break;

    // 下一窗回退 overlap 保证衔接，再前推到边界（从句/行首开始）
    let next = Math.max(start + 1, end - safeOverlap);
    const snappedNext = firstBoundaryAtOrAfter(boundaries, next, end - 1);
    if (snappedNext !== null) next = snappedNext;
    start = next;
  }
  return chunks;
}

/** 收集边界下标：句读/换行字符之后的位置 */
function collectBoundaries(text: string): number[] {
  const out: number[] = [];
  SENTENCE_END.lastIndex = 0;
  let m: RegExpExecArray | null;
  while ((m = SENTENCE_END.exec(text)) !== null) {
    out.push(m.index + 1);
  }
  return out;
}

/** [lo, hi] 内最大的边界下标；无边界返回 null */
function lastBoundaryAtOrBefore(boundaries: number[], lo: number, hi: number): number | null {
  let best: number | null = null;
  for (const b of boundaries) {
    if (b < lo) continue;
    if (b > hi) break;
    best = b;
  }
  return best;
}

/** [lo, hi] 内最小的边界下标；无边界返回 null */
function firstBoundaryAtOrAfter(boundaries: number[], lo: number, hi: number): number | null {
  for (const b of boundaries) {
    if (b < lo) continue;
    if (b > hi) return null;
    return b;
  }
  return null;
}
