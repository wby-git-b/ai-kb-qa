/**
 * 定长滑窗分块（纯函数）：中文按字符友好，size=1000 / overlap=200。
 * 最后不足一个窗口也产出；空文本返回空数组。
 */
export function chunkText(text: string, size = 1000, overlap = 200): string[] {
  const normalized = text.replace(/\r\n/g, '\n').trim();
  if (normalized.length === 0) {
    return [];
  }
  if (normalized.length <= size) {
    return [normalized];
  }
  const chunks: string[] = [];
  const step = size - overlap;
  for (let start = 0; start < normalized.length; start += step) {
    const chunk = normalized.slice(start, start + size).trim();
    if (chunk) {
      chunks.push(chunk);
    }
    if (start + size >= normalized.length) {
      break;
    }
  }
  return chunks;
}
