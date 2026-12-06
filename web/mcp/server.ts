/**
 * 知识库 MCP Server —— 把 RAG 检索能力以标准 MCP 协议对外（能力外溢）。
 * 工具：whoami（身份自检）/ ask（带引用问答）/ search_knowledge（检索）/ list_documents（列文档）/ read_document（读原文）。
 *
 * 运行（stdio，供 pi / Cursor / Claude Desktop 等 MCP client 挂载）：
 *   KB_USER_EMAIL=you@example.com npx tsx mcp/server.ts
 *
 * 可选 streamable HTTP（无会话模式，仅绑 127.0.0.1，需 Bearer 鉴权）：
 *   KB_USER_EMAIL=you@example.com MCP_HTTP_TOKEN=<token> npx tsx mcp/server.ts --http 3100
 *
 * 安全边界：按 KB_USER_EMAIL 限定单一用户的知识库；仅暴露只读工具。
 */
// 必须是第一个 import：先加载 .env 再触达 Prisma
import './load-env';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/db';
import { documentScopeWhere } from '../lib/kb-scope';
import { answerQuestion } from '../lib/rag/answer';
import { retrieve, type RetrieveFilters } from '../lib/rag/retriever';

interface ServerScope {
  userId: string;
  /** 绑定账号的邮箱：whoami 回显，防"配错 KB_USER_EMAIL 静默看别人数据" */
  email: string;
  knowledgeBaseId?: string;
}

/** 以 KB_USER_EMAIL（必填）/ KB_KNOWLEDGE_BASE_ID（可选）确定服务范围 */
async function resolveScope(): Promise<ServerScope> {
  const email = process.env.KB_USER_EMAIL;
  if (!email) {
    console.error('缺少 KB_USER_EMAIL 环境变量（MCP server 需要限定用户范围）');
    process.exit(1);
  }
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    console.error(`用户不存在：${email}`);
    process.exit(1);
  }
  return {
    userId: user.id,
    email: user.email,
    knowledgeBaseId: process.env.KB_KNOWLEDGE_BASE_ID || undefined,
  };
}

export function createKbMcpServer(scope: ServerScope): McpServer {
  const server = new McpServer({ name: 'ai-kb-qa', version: '0.1.0' });

  server.registerTool(
    'whoami',
    {
      description:
        '回显当前 MCP 连接绑定的用户与知识库范围。接入后先调用本工具自检身份，' +
        '确认绑定的是自己的账号——KB_USER_EMAIL 配错会静默读到别人的知识库。',
      inputSchema: {},
    },
    async () => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            boundEmail: scope.email,
            userId: scope.userId,
            knowledgeBaseId: scope.knowledgeBaseId ?? '（全部可访问知识库）',
          }),
        },
      ],
    }),
  );

  server.registerTool(
    'ask',
    {
      description:
        '对知识库提问，返回带引用编号的完整回答（RAG：检索 → 生成）。' +
        'answer 正文中的【n】对应 sources 数组第 n 项（含文件名/偏移量/片段），可据此回原文核对。',
      inputSchema: {
        question: z.string().describe('要提问的问题'),
        topK: z.number().int().min(1).max(20).optional().describe('检索条数，默认 4'),
      },
    },
    async (args: { question: string; topK?: number }) => {
      const result = await answerQuestion(scope.userId, args.question, {
        knowledgeBaseId: scope.knowledgeBaseId,
        topK: args.topK,
      });
      return { content: [{ type: 'text', text: JSON.stringify(result) }] };
    },
  );

  server.registerTool(
    'search_knowledge',
    {
      description:
        '在知识库中检索与问题相关的资料片段（pgvector 语义检索）。' +
        '可选 filename（文件名模糊匹配）、dateFrom/dateTo（YYYY-MM-DD）过滤。',
      inputSchema: {
        query: z.string().describe('检索关键词或问题'),
        filename: z.string().optional().describe('按文件名模糊过滤'),
        dateFrom: z.string().optional().describe('起始日期 YYYY-MM-DD'),
        dateTo: z.string().optional().describe('结束日期 YYYY-MM-DD'),
      },
    },
    async (args: {
      query: string;
      filename?: string;
      dateFrom?: string;
      dateTo?: string;
    }) => {
      const filters: RetrieveFilters = {
        knowledgeBaseId: scope.knowledgeBaseId,
        filename: args.filename,
        dateFrom: args.dateFrom,
        dateTo: args.dateTo,
      };
      const chunks = await retrieve(scope.userId, args.query, filters);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              count: chunks.length,
              sources: chunks.map((c, i) => ({
                n: i + 1,
                filename: c.filename,
                chunkIndex: c.chunkIndex,
                score: Number(c.score.toFixed(4)),
                startOffset: c.startOffset,
                endOffset: c.endOffset,
                content: c.content,
              })),
            }),
          },
        ],
      };
    },
  );

  server.registerTool(
    'list_documents',
    {
      description: '列出知识库中的文档（文件名、分块数、入库时间、来源）。',
      inputSchema: {},
    },
    async () => {
      const documents = await prisma.document.findMany({
        where: {
          status: 'READY',
          ...documentScopeWhere(scope.userId, scope.knowledgeBaseId),
        },
        orderBy: { createdAt: 'desc' },
        select: { id: true, filename: true, chunkCount: true, createdAt: true, source: true },
      });
      return { content: [{ type: 'text', text: JSON.stringify({ count: documents.length, documents }) }] };
    },
  );

  server.registerTool(
    'read_document',
    {
      description: '按文件名或文档 ID 读取文档原文（超过约 8000 字截断）。',
      inputSchema: {
        documentId: z.string().optional().describe('文档 ID'),
        filename: z.string().optional().describe('文件名模糊匹配'),
      },
    },
    async (args: { documentId?: string; filename?: string }) => {
      if (!args.documentId && !args.filename) {
        return { content: [{ type: 'text', text: '错误：需要提供 documentId 或 filename' }], isError: true };
      }
      const document = await prisma.document.findFirst({
        where: {
          ...(args.documentId ? { id: args.documentId } : {}),
          ...(args.filename ? { filename: { contains: args.filename } } : {}),
          status: 'READY',
          ...documentScopeWhere(scope.userId, scope.knowledgeBaseId),
        },
      });
      if (!document) {
        return { content: [{ type: 'text', text: '文档不存在' }], isError: true };
      }
      const content = document.content ?? '';
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify({
              filename: document.filename,
              truncated: content.length > 8000,
              content: content.slice(0, 8000),
            }),
          },
        ],
      };
    },
  );

  return server;
}

async function main() {
  // 独立进程不走 Next 的 .env 自动加载；Node 22 原生支持（文件不存在时忽略，如 CI 注入环境变量的场景）
  try {
    process.loadEnvFile('.env');
  } catch {
    /* .env 不存在 */
  }
  const scope = await resolveScope();
  const httpFlag = process.argv.indexOf('--http');
  if (httpFlag >= 0) {
    const port = Number(process.argv[httpFlag + 1] ?? 3100);
    // HTTP 模式安全基线：仅绑回环 + Bearer token + body 上限；
    // 缺 token 拒绝启动——绝不提供"无鉴权 + 全网卡"的组合
    const token = process.env.MCP_HTTP_TOKEN;
    if (!token) {
      console.error('✗ --http 模式必须设置 MCP_HTTP_TOKEN（Bearer 鉴权），拒绝无鉴权启动');
      process.exit(1);
    }
    const MAX_BODY_BYTES = 1024 * 1024;

    // 无会话模式：每个请求独立 transport，便于负载均衡与 curl 调试
    const httpServer = createServer(async (req, res) => {
      if (req.method === 'POST' && req.url === '/mcp') {
        const provided = (req.headers.authorization ?? '').replace(/^Bearer\s+/i, '');
        const a = createHash('sha256').update(provided).digest();
        const b = createHash('sha256').update(token).digest();
        if (!provided || !timingSafeEqual(a, b)) {
          res.writeHead(401, { 'content-type': 'application/json' });
          res.end(JSON.stringify({ error: 'unauthorized' }));
          return;
        }
        const server = createKbMcpServer(scope);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        const chunks: Buffer[] = [];
        let size = 0;
        for await (const chunk of req) {
          size += (chunk as Buffer).length;
          if (size > MAX_BODY_BYTES) {
            res.writeHead(413).end();
            return;
          }
          chunks.push(chunk as Buffer);
        }
        await transport.handleRequest(req, res, JSON.parse(Buffer.concat(chunks).toString() || '{}'));
        return;
      }
      res.writeHead(404).end();
    });
    // 显式绑定回环地址：不做全网卡暴露
    httpServer.listen(port, '127.0.0.1', () => {
      console.error(`ai-kb MCP server (streamable HTTP) listening on http://127.0.0.1:${port}/mcp`);
    });
    return;
  }

  const server = createKbMcpServer(scope);
  await server.connect(new StdioServerTransport());
  console.error('ai-kb MCP server (stdio) ready');
}

// 以进程入口运行（stdio/HTTP server 生命周期跟随进程）
main().catch((err) => {
  console.error(err);
  process.exit(1);
});
