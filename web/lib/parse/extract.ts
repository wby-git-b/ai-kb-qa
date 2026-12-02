import * as cheerio from 'cheerio';

export function extractTextFromBuffer(buf: Buffer): string {
  return buf
    .toString('utf8')
    .replace(/^﻿/, '')
    .replace(/\r\n/g, '\n')
    .trim();
}

/** PDF → 纯文本（unpdf，无原生依赖） */
export async function extractTextFromPdf(buf: Buffer): Promise<string> {
  const { extractText, getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(buf));
  const { text } = await extractText(pdf, { mergePages: true });
  return text.replace(/\r\n/g, '\n').trim();
}

/** 网页 URL → 正文文本（cheerio 去标签/脚本/样式） */
export async function extractTextFromUrl(url: string): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(15000),
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; kb-ingest/1.0)' },
  });
  if (!res.ok) throw new Error(`抓取网页失败: HTTP ${res.status}`);
  const html = await res.text();
  const $ = cheerio.load(html);
  $('script, style, nav, header, footer, noscript').remove();
  const text = $('body').text().replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new Error('网页正文为空');
  return text;
}
