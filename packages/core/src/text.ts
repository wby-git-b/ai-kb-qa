/**
 * 文本归一化：去 UTF-8 BOM、CRLF → LF、去首尾空白。
 * 上传（Uint8Array）与入库（string）共用同一套规则，保证 chunk 偏移量一致。
 * 不依赖 Node Buffer，便于在任意运行时/打包目标中使用。
 */
const utf8 = new TextDecoder('utf-8');

export function normalizeText(input: string | Uint8Array): string {
  const text = typeof input === 'string' ? input : utf8.decode(input);
  return text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').trim();
}
