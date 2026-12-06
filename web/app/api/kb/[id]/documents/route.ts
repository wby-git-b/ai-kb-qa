import { BadRequestError, BlockedUrlError, ConflictError, fnv1a } from '@ai-kb/core';
import { Prisma } from '@prisma/client';
import { requireKb, requireKbAccess, requireUser } from '@/lib/auth';
import { logActivity } from '@/lib/activity';
import { prisma } from '@/lib/db';
import { getServiceConfig } from '@/lib/env';
import { assertSameOrigin, jsonOk, logEvent, withRoute } from '@/lib/http';
import {
  ALLOWED_UPLOAD_EXTENSIONS,
  ALLOWED_UPLOAD_MIME_TYPES,
  decodeText,
  extensionOf,
  extractTextFromPdf,
  extractTextFromUrl,
  filenameFromUrl,
} from '@/lib/parse/extract';
import { ingestDocument } from '@/lib/rag/ingest';
import { enforceNamed } from '@/lib/ratelimit';

export const dynamic = 'force-dynamic';
export const maxDuration = 120;

type Params = { params: Promise<{ id: string }> };

export const GET = withRoute(
  'GET /api/kb/:id/documents',
  async (_meta, _req: Request, { params }: Params) => {
    const user = await requireUser();
    const { id } = await params;
    await requireKb(user.userId, id);

    // 列表只回元数据：content 全文可达 MB 级，需要时走文档详情接口
    const documents = await prisma.document.findMany({
      where: { knowledgeBaseId: id },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        knowledgeBaseId: true,
        filename: true,
        mimeType: true,
        sizeBytes: true,
        source: true,
        sourceUrl: true,
        status: true,
        errorMessage: true,
        chunkCount: true,
        createdAt: true,
      },
    });
    return jsonOk(documents);
  },
);

/**
 * 入库：multipart 文件（.txt/.md/.pdf）或表单字段 url=网页地址。
 * 同步跑完分块 + 向量化；解析/校验失败返回 400，不会落一条坏数据。
 */
export const POST = withRoute(
  'POST /api/kb/:id/documents',
  async (_meta, req: Request, { params }: Params) => {
    assertSameOrigin(req);
    const env = getServiceConfig();
    const user = await requireUser();
    const { id } = await params;
    // 上传/入库属于写操作：editor 及以上
    await requireKbAccess(user.userId, id, 'editor');
    await enforceNamed('kb:upload', user.userId, 'upload');

    const form = await req.formData();
    const urlField = form.get('url');

    let filename: string;
    let mimeType: string;
    let sizeBytes: number;
    let text: string;
    let source = 'upload';
    let sourceUrl: string | null = null;

    try {
      if (typeof urlField === 'string' && urlField.trim()) {
        sourceUrl = urlField.trim();
        text = await extractTextFromUrl(sourceUrl, { maxBytes: env.FETCH_MAX_BYTES });
        source = 'url';
        // 同站不同页面必须各自成文档：只用 hostname 会让第二篇同站文章顶掉第一篇
        filename = filenameFromUrl(sourceUrl);
        mimeType = 'text/html';
        sizeBytes = Buffer.byteLength(text, 'utf8');
      } else {
        const file = form.get('file');
        if (!(file instanceof File)) {
          throw new BadRequestError('请选择文件或提供 url');
        }

        filename = file.name || 'untitled.txt';
        const ext = extensionOf(filename);
        if (
          !ALLOWED_UPLOAD_EXTENSIONS.includes(
            ext as (typeof ALLOWED_UPLOAD_EXTENSIONS)[number],
          )
        ) {
          throw new BadRequestError('仅支持 .txt / .md / .pdf 文件', 'unsupported_file_type');
        }
        if (file.size === 0) {
          throw new BadRequestError('文件内容为空');
        }
        if (file.size > env.MAX_UPLOAD_BYTES) {
          throw new BadRequestError(
            `文件不能超过 ${Math.round(env.MAX_UPLOAD_BYTES / 1024 / 1024)}MB`,
            'file_too_large',
          );
        }

        mimeType = file.type || 'text/plain';
        const mimeOk = ALLOWED_UPLOAD_MIME_TYPES.includes(
          mimeType as (typeof ALLOWED_UPLOAD_MIME_TYPES)[number],
        );
        if (file.type && !mimeOk) {
          throw new BadRequestError(`不支持的文件类型：${file.type}`, 'unsupported_file_type');
        }

        sizeBytes = file.size;
        const buf = Buffer.from(await file.arrayBuffer());
        text = ext === '.pdf' ? await extractTextFromPdf(buf) : decodeText(buf);
      }
    } catch (err) {
      if (err instanceof BadRequestError) throw err;
      // SSRF 拦截单独给错误码，与"文档解析失败"区分开，便于排查
      if (err instanceof BlockedUrlError) {
        throw new BadRequestError(err.message, 'unsafe_url');
      }
      // 解析类错误（PDF 损坏等）统一 400：受控文案回传，原始报错只进日志（防泄露）
      logEvent('warn', 'doc_parse_failed', {
        message: err instanceof Error ? err.message : String(err),
      });
      throw new BadRequestError('解析失败：无法提取文档正文', 'parse_failed');
    }

    if (!text.trim()) {
      throw new BadRequestError('文档内容为空');
    }

    // 同名替换（增量更新）：同库同名文档视为同一份资料的新版本，旧版连同分块一并删除
    const replaced = await prisma.document.deleteMany({
      where: { knowledgeBaseId: id, filename },
    });

    // content 在创建时落库：入库失败后可凭原文重试，不依赖上传方再传一次
    let document;
    try {
      document = await prisma.document.create({
        data: {
          knowledgeBaseId: id,
          filename,
          mimeType,
          sizeBytes,
          source,
          sourceUrl,
          content: text,
          status: 'PROCESSING',
        },
      });
    } catch (err) {
      // 并发同名上传：deleteMany+create 竞态撞唯一约束，按冲突提示而非 500
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        throw new ConflictError('同名文档正在处理中，请稍后重试');
      }
      throw err;
    }

    // 入库转后台：立即返回 PROCESSING，前端轮询到 READY/FAILED。
    // 同步等待会让大文档向量化（数百次 embed 调用）顶掉路由 maxDuration/反向代理超时，
    // 客户端拿到网络异常、文档却卡在 PROCESSING 无人处理。
    void ingestDocument({ documentId: document.id, knowledgeBaseId: id, text }).catch((err) => {
      // ingestDocument 内部已兜底置 FAILED，这里的 catch 只防"落库前抛出"的意外
      logEvent('error', 'ingest_unexpected_error', {
        message: err instanceof Error ? err.message : String(err),
      });
    });

    await logActivity({
      knowledgeBaseId: id,
      actorId: user.userId,
      kind: replaced.count > 0 ? 'doc_replaced' : 'doc_uploaded',
      target: filename,
    });

    // replacedCount 让前端能明确提示"覆盖旧版本"，而不是和新上传长得一模一样
    return jsonOk({ ...document, replacedCount: replaced.count }, 201);
  },
);
