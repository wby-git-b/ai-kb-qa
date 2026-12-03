import type { ChunkBlock } from './types';

export const DEFAULT_CHUNK_SIZE = 1000;
export const DEFAULT_CHUNK_OVERLAP = 200;

/**
 * 定长滑窗分块（含字符偏移量，供引用溯源跳转原文）。
 * - 中文按字符友好，size/overlap 以字符为单位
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
  const step = safeSize - safeOverlap;

  if (normalized.length <= safeSize) {
    return [{ text: normalized, start: 0, end: normalized.length }];
  }

  const chunks: ChunkBlock[] = [];
  for (let start = 0; start < normalized.length; start += step) {
    const raw = normalized.slice(start, start + safeSize);
    const trimmed = raw.trim();
    if (trimmed) {
      const padLeft = raw.length - raw.trimStart().length;
      chunks.push({
        text: trimmed,
        start: start + padLeft,
        end: start + padLeft + trimmed.length,
      });
    }
    if (start + safeSize >= normalized.length) break;
  }
  return chunks;
}
