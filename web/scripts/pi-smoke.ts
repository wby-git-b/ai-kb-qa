/**
 * pi 引擎端到端冒烟：登录 → 建会话 → mode:'pi' 问答 → 断言流协议。
 *   npx tsx scripts/pi-smoke.ts
 */
const base = 'http://localhost:3000';

async function run() {
  const j = (x: unknown) => JSON.stringify(x);

  let r = await fetch(base + '/api/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: j({ email: 'demo@ai.com', password: '12345678' }),
  });
  const cookie = (r.headers.get('set-cookie') ?? '').split(';')[0];
  console.log('login:', r.status);

  r = await fetch(base + '/api/conversations', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: j({}),
  });
  const conv = (await r.json()) as { id: string };
  console.log('conversation:', r.status, conv.id);

  const started = Date.now();
  r = await fetch(base + '/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', cookie },
    body: j({
      conversationId: conv.id,
      mode: 'pi',
      messages: [
        { id: 'm1', role: 'user', parts: [{ type: 'text', text: '只看产品相关的文件：文档上传支持什么格式？' }] },
      ],
    }),
  });
  console.log('chat status:', r.status);
  const text = await r.text();

  const tokens = [...text.matchAll(/"type":"text-delta"[^}]*"delta":"((?:[^"\\]|\\.)*)"/g)]
    .map((m) => m[1])
    .join('');
  const hasSources = text.includes('"type":"data-sources"');
  const hasEnd = text.includes('"type":"text-end"');
  const toolRuns = (text.match(/search_knowledge/g) ?? []).length;

  console.log('回答:', tokens.slice(0, 220));
  console.log('---');
  console.log('data-sources:', hasSources, '| text-end:', hasEnd, '| 提及检索:', toolRuns > 0, '| 流字节:', text.length);

  // 落库验证
  r = await fetch(base + '/api/conversations/' + conv.id, {
    headers: { cookie },
  });
  const detail = (await r.json()) as { messages: Array<{ role: string; content: string }> };
  const last = detail.messages[detail.messages.length - 1];
  console.log('落库末条:', last?.role, '|', (last?.content ?? '').slice(0, 100));

  const ok = r.status === 200 && tokens.length > 10 && hasSources && hasEnd && last?.role === 'assistant';
  console.log(ok ? 'PI-SMOKE OK' : 'PI-SMOKE FAILED');
  process.exit(ok ? 0 : 1);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
