import { lookup } from 'node:dns/promises';
import { assertSafeHttpUrl, fnv1a, normalizeText, type UrlResolver } from '@ai-kb/core';
import * as cheerio from 'cheerio';

/** 生产用 DNS 解析器：返回全部 A/AAAA 记录供 SSRF 校验 */
const dnsResolve: UrlResolver = async (hostname) => {
  const records = await lookup(hostname, { all: true, verbatim: true });
  return records.map((r) => r.address);
};

/** 允许上传的扩展名与 MIME（双重校验，避免仅靠扩展名判断） */
export const ALLOWED_UPLOAD_EXTENSIONS = ['.txt', '.md', '.pdf'] as const;
export const ALLOWED_UPLOAD_MIME_TYPES = [
  'text/plain',
  'text/markdown',
  'text/x-markdown',
  'application/pdf',
  'application/octet-stream', // 部分浏览器对 .md 上报该类型
] as const;

export function extensionOf(filename: string): string {
  const idx = filename.lastIndexOf('.');
  return idx >= 0 ? filename.slice(idx).toLowerCase() : '';
}

/**
 * URL 入库文件名：hostname + path 摘要 + URL 哈希后缀。
 * 只用 hostname 会同站不同页互删（同名替换语义撞车），哈希后缀保证不同 URL 永不同名；
 * 同一 URL 重抓得到相同文件名，仍命中"同名替换 = 新版本"语义。
 */
export function filenameFromUrl(sourceUrl: string): string {
  const url = new URL(sourceUrl);
  const path = url.pathname.replace(/\/+$/, '');
  const raw = `${url.hostname}${path}`;
  // 保留中英文与常见分隔符，其余替换为 _，并截断防止超长文件名
  const readable = raw.replace(/[^\w.\-一-龥]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 80);
  const hash = fnv1a(sourceUrl).toString(36);
  return `${readable || 'page'}_${hash}.html`;
}

export function decodeText(buf: Buffer | Uint8Array): string {
  return normalizeText(buf);
}

/** PDF → 纯文本（unpdf，无原生依赖） */
export async function extractTextFromPdf(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return text.replace(/\r\n/g, '\n').trim();
}

/** 带大小上限地读取响应体，超限立即中止（防大响应打爆内存） */
async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return '';
  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: false });
  let received = 0;
  let text = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      if (received > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`响应体超过 ${Math.round(maxBytes / 1024 / 1024)}MB 限制`);
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock?.();
  }
}

const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308]);

/**
 * 网页 → 正文文本。
 * SSRF 防护：首跳与每次重定向都重新校验目标地址；响应体限流；整体 15s 超时。
 */
export async function extractTextFromUrl(
  rawUrl: string,
  options: { maxBytes: number; maxRedirects?: number } = { maxBytes: 5 * 1024 * 1024 },
): Promise<string> {
  const maxRedirects = options.maxRedirects ?? 3;
  let current = await assertSafeHttpUrl(rawUrl, { resolve: dnsResolve });

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const res = await fetch(current, {
      redirect: 'manual',
      signal: AbortSignal.timeout(15000),
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; kb-ingest/1.0)' },
    });

    if (REDIRECT_STATUS.has(res.status)) {
      const location = res.headers.get('location');
      await res.body?.cancel().catch(() => undefined);
      if (!location) throw new Error('重定向缺少 Location');
      current = await assertSafeHttpUrl(new URL(location, current).toString(), {
        resolve: dnsResolve,
      });
      continue;
    }

    if (!res.ok) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error(`抓取网页失败: HTTP ${res.status}`);
    }

    const contentType = res.headers.get('content-type') ?? '';
    if (contentType && !/text\/html|application\/xhtml|text\/plain/i.test(contentType)) {
      await res.body?.cancel().catch(() => undefined);
      throw new Error('仅支持抓取 HTML / 纯文本页面');
    }

    const html = await readCapped(res, options.maxBytes);
    const $ = cheerio.load(html);
    $('script, style, nav, header, footer, noscript, iframe').remove();
    const text = $('body')
      .text()
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (!text) throw new Error('网页正文为空');
    return text;
  }

  throw new Error('重定向次数过多');
}
