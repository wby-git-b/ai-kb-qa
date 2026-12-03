/**
 * 知识库 MCP Server —— 把 RAG 检索能力以标准 MCP 协议对外（能力外溢）。
 *
 * 运行（stdio，供 pi / Cursor / Claude Desktop 等 MCP client 挂载）：
 *   KB_USER_EMAIL=you@example.com npx tsx mcp/server.ts
 *
 * 可选 streamable HTTP（无会话模式）：
 *   KB_USER_EMAIL=you@example.com npx tsx mcp/server.ts --http 3100
 *
 * 安全边界：按 KB_USER_EMAIL 限定单一用户的知识库；仅暴露只读工具。
 */
// 必须是第一个 import：先加载 .env 再触达 Prisma
import './load-env';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createServer } from 'node:http';
import { z } from 'zod';
import { prisma } from '../lib/db';
import { retrieve, type RetrieveFilters } from '../lib/rag/retriever';

interface ServerScope {
  userId: string;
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
    knowledgeBaseId: process.env.KB_KNOWLEDGE_BASE_ID || undefined,
  };
}

export function createKbMcpServer(scope: ServerScope): McpServer {
  const server = new McpServer({ name: 'ai-kb-qa', version: '0.1.0' });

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
          ...(scope.knowledgeBaseId
            ? { knowledgeBaseId: scope.knowledgeBaseId }
            : { knowledgeBase: { ownerId: scope.userId } }),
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
          ...(scope.knowledgeBaseId
            ? { knowledgeBaseId: scope.knowledgeBaseId }
            : { knowledgeBase: { ownerId: scope.userId } }),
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
    // 无会话模式：每个请求独立 transport，便于负载均衡与 curl 调试
    const httpServer = createServer(async (req, res) => {
      if (req.method === 'POST' && req.url === '/mcp') {
        const server = createKbMcpServer(scope);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
        res.on('close', () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        const chunks: Buffer[] = [];
        for await (const chunk of req) chunks.push(chunk as Buffer);
        await transport.handleRequest(req, res, JSON.parse(Buffer.concat(chunks).toString() || '{}'));
        return;
      }
      res.writeHead(404).end();
    });
    httpServer.listen(port, () => {
      console.error(`ai-kb MCP server (streamable HTTP) listening on http://localhost:${port}/mcp`);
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
