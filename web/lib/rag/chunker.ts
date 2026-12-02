export interface ChunkBlock {
  text: string;
  /** 在归一化原文中的字符区间 [start, end) */
  start: number;
  end: number;
}

/**
 * 定长滑窗分块（含字符偏移量，供引用溯源跳转原文）：
 * size=1000 / overlap=200，中文按字符友好；空文本返回空数组。
 */
export function chunkText(text: string, size = 1000, overlap = 200): ChunkBlock[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) return [];
  if (normalized.length <= size) {
    return [{ text: normalized, start: 0, end: normalized.length }];
  }
  const chunks: ChunkBlock[] = [];
  const step = size - overlap;
  for (let start = 0; start < normalized.length; start += step) {
    const raw = normalized.slice(start, start + size);
    const trimmed = raw.trim();
    if (trimmed) {
      const padLeft = raw.length - raw.trimStart().length;
      chunks.push({
        text: trimmed,
        start: start + padLeft,
        end: start + padLeft + trimmed.length,
      });
    }
    if (start + size >= normalized.length) break;
  }
  return chunks;
}
