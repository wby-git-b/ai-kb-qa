/**
 * MCP Server 冒烟：以官方 SDK client 通过 stdio 拉起 server 并调用三个工具。
 *   KB_USER_EMAIL=eval@example.com npx tsx scripts/mcp-smoke.ts
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

async function main() {
  try {
    process.loadEnvFile('.env');
  } catch {
    /* .env 不存在 */
  }
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: ['--import', 'tsx', 'mcp/server.ts'],
    env: {
      ...process.env,
      KB_USER_EMAIL: process.env.KB_USER_EMAIL ?? 'eval@example.com',
    },
    stderr: 'inherit',
  });

  const client = new Client({ name: 'ai-kb-smoke', version: '0.1.0' });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log('tools:', tools.tools.map((t) => t.name).join(', '));

  const search = await client.callTool({
    name: 'search_knowledge',
    arguments: { query: '报销单什么时候提交' },
  });
  console.log('search_knowledge →', JSON.stringify(search.content).slice(0, 200));

  const list = await client.callTool({ name: 'list_documents', arguments: {} });
  console.log('list_documents →', JSON.stringify(list.content).slice(0, 200));

  const read = await client.callTool({
    name: 'read_document',
    arguments: { filename: '报销' },
  });
  console.log('read_document →', JSON.stringify(read.content).slice(0, 200));

  await client.close();
  console.log('MCP smoke OK');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
