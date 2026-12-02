import { NextResponse } from 'next/server';
import { getSessionUser, requireKb, unauthorized } from '@/lib/auth';
import { prisma } from '@/lib/db';
import {
  extractTextFromBuffer,
  extractTextFromPdf,
  extractTextFromUrl,
} from '@/lib/parse/extract';
import { ingestDocument } from '@/lib/rag/ingest';

export const dynamic = 'force-dynamic';

const MAX_FILE_BYTES = 2 * 1024 * 1024;

type Params = { params: Promise<{ id: string }> };

export async function GET(_req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    await requireKb(user.userId, id);
    const documents = await prisma.document.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'desc' },
    });
    return NextResponse.json(documents);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }
}

/**
 * 入库接口：multipart 上传文件（.txt/.md/.pdf ≤2MB）
 * 或表单字段 url=网页地址（cheerio 抽正文）。同步走完入库流水线。
 */
export async function POST(req: Request, { params }: Params) {
  const user = await getSessionUser();
  if (!user) return unauthorized();
  const { id } = await params;
  try {
    await requireKb(user.userId, id);
  } catch (err) {
    return NextResponse.json({ error: (err as Error).message }, { status: 404 });
  }

  const form = await req.formData();
  const url = form.get('url');

  let filename: string;
  let mimeType: string;
  let sizeBytes: number;
  let text: string;
  let source = 'upload';
  let sourceUrl: string | null = null;

  try {
    if (typeof url === 'string' && url.trim()) {
      sourceUrl = url.trim();
      text = await extractTextFromUrl(sourceUrl);
      source = 'url';
      filename = new URL(sourceUrl).hostname + '.html';
      mimeType = 'text/html';
      sizeBytes = text.length;
    } else {
      const file = form.get('file');
      if (!(file instanceof File)) {
        return NextResponse.json({ error: '请选择文件或提供 url' }, { status: 400 });
      }
      filename = file.name || 'untitled.txt';
      mimeType = file.type || 'text/plain';
      sizeBytes = file.size;
      if (file.size > MAX_FILE_BYTES) {
        return NextResponse.json({ error: '文件不能超过 2MB' }, { status: 400 });
      }
      const buf = Buffer.from(await file.arrayBuffer());
      text = filename.toLowerCase().endsWith('.pdf')
        ? await extractTextFromPdf(buf)
        : extractTextFromBuffer(buf);
    }
  } catch (err) {
    return NextResponse.json({ error: `解析失败：${(err as Error).message}` }, { status: 400 });
  }

  if (!text) {
    return NextResponse.json({ error: '文档内容为空' }, { status: 400 });
  }

  const document = await prisma.document.create({
    data: {
      knowledgeBaseId: id,
      filename,
      mimeType,
      sizeBytes,
      source,
      sourceUrl,
      status: 'PROCESSING',
    },
  });

  await ingestDocument({ documentId: document.id, knowledgeBaseId: id, text });

  const result = await prisma.document.findUnique({ where: { id: document.id } });
  return NextResponse.json(result, { status: 201 });
}
