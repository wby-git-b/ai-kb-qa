/**
 * RAG 黄金评测脚本：
 *   npm run eval
 *
 * 流程：固定文档入库（幂等重建）→ 逐条检索 → 检索命中率(hit@k)
 *       真实 LLM 可用时追加回答关键词命中率 → 输出 eval/report.md
 * 环境：需要 DATABASE_URL（PG+pgvector）；无 OPENAI_API_KEY 时跳过回答评测。
 */
import { streamText } from 'ai';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import { buildChatMessages } from '@ai-kb/core';
import { prisma } from '../lib/db';
import { getModel } from '../lib/llm';
import { hashPassword } from '../lib/password';
import { ingestDocument } from '../lib/rag/ingest';
import { retrieve } from '../lib/rag/retriever';
import { CASES, FIXTURES } from './fixtures';

const TOP_K = 4;

/** 评测报告会进 git：内部网关的模型 ID 脱敏后写入 */
function redactModelName(model: string): string {
  return /^[^/]+\//i.test(model) ? '真实 LLM（模型名已脱敏）' : model;
}

async function setupFixtures(userId: string): Promise<string> {
  let kb = await prisma.knowledgeBase.findFirst({
    where: { ownerId: userId, name: 'eval-fixture' },
  });
  if (!kb) {
    kb = await prisma.knowledgeBase.create({
      data: { ownerId: userId, name: 'eval-fixture', description: '黄金评测固定文档' },
    });
  }
  // 幂等重建文档
  await prisma.document.deleteMany({ where: { knowledgeBaseId: kb.id } });
  for (const fixture of FIXTURES) {
    const doc = await prisma.document.create({
      data: {
        knowledgeBaseId: kb.id,
        filename: fixture.filename,
        mimeType: 'text/markdown',
        sizeBytes: fixture.content.length,
        content: fixture.content,
        status: 'PROCESSING',
      },
    });
    await ingestDocument({
      documentId: doc.id,
      knowledgeBaseId: kb.id,
      text: fixture.content,
    });
  }
  return kb.id;
}

async function main() {
  const email = 'eval@example.com';
  let user = await prisma.user.findUnique({ where: { email } });
  if (!user) {
    user = await prisma.user.create({
      data: { email, passwordHash: await hashPassword('eval-password-1'), name: 'eval' },
    });
  }

  console.log(`▶ 准备固定文档（${FIXTURES.length} 篇）…`);
  await setupFixtures(user.id);

  const useRealLLM = !!process.env.OPENAI_API_KEY;
  console.log(`▶ 评测模式：embedding=${process.env.EMBEDDING_PROVIDER ?? 'mock'}，LLM=${useRealLLM ? process.env.LLM_MODEL : 'mock（跳过回答评测）'}`);
  console.log(`▶ 用例数：${CASES.length}，top-k=${TOP_K}\n`);

  let hits = 0;
  let answerChecked = 0;
  let answerHits = 0;
  const rows: string[] = [];

  for (const c of CASES) {
    const retrieved = await retrieve(user.id, c.question, { ...c.filters, topK: TOP_K });
    const filenames = retrieved.map((r) => r.filename);
    const hit = filenames.includes(c.expectedSource);
    if (hit) hits += 1;

    let answerMark = '—';
    if (useRealLLM && c.expectedKeywords?.length) {
      const { system, messages } = buildChatMessages(c.question, retrieved, []);
      const result = streamText({ model: getModel(), system, messages });
      const text = await result.text;
      answerChecked += 1;
      const ok = c.expectedKeywords.some((k) => text.includes(k));
      if (ok) answerHits += 1;
      answerMark = ok ? '✅' : '❌';
    }

    const filterNote = c.filters ? `（过滤 ${JSON.stringify(c.filters)}）` : '';
    console.log(
      `${hit ? '✓' : '✗'} ${c.id} ${c.question}${filterNote} → ${filenames.join(', ') || '(无命中)'}`,
    );
    rows.push(
      `| ${c.id} | ${c.question}${filterNote} | ${hit ? '✅' : '❌'} | ${filenames.join(', ') || '(无)'} | ${answerMark} |`,
    );
  }

  const hitRate = ((hits / CASES.length) * 100).toFixed(1);
  const answerRate =
    answerChecked > 0 ? ((answerHits / answerChecked) * 100).toFixed(1) : '—';

  const report = `# RAG 评测报告

- 时间：${new Date().toISOString()}
- 检索：top-${TOP_K}，embedding=${process.env.EMBEDDING_PROVIDER ?? 'mock'}（dim ${process.env.EMBEDDING_DIM ?? 1536}）
- 生成：${useRealLLM ? redactModelName(process.env.LLM_MODEL ?? '') : 'mock（跳过回答评测）'}

## 汇总

| 指标 | 结果 |
|---|---|
| 检索命中率 hit@${TOP_K} | **${hitRate}%**（${hits}/${CASES.length}） |
| 回答关键词命中率 | **${answerRate}%**${answerChecked > 0 ? `（${answerHits}/${answerChecked}）` : '（未启用）'} |

## 明细

| ID | 问题 | 检索命中 | top-${TOP_K} 返回 | 回答 |
|---|---|---|---|---|
${rows.join('\n')}
`;

  mkdirSync(join(process.cwd(), 'eval'), { recursive: true });
  writeFileSync(join(process.cwd(), 'eval', 'report.md'), report, 'utf8');

  console.log(`\n════════ 汇总 ════════`);
  console.log(`检索命中率 hit@${TOP_K}: ${hitRate}% (${hits}/${CASES.length})`);
  if (answerChecked > 0) {
    console.log(`回答关键词命中率: ${answerRate}% (${answerHits}/${answerChecked})`);
  }
  console.log(`报告已写入 eval/report.md`);

  // CI 兜底线：检索命中率过低视为失败（可用环境变量覆盖）
  const minHitRate = Number(process.env.EVAL_MIN_HIT_RATE ?? 0.5);
  if (hits / CASES.length < minHitRate) {
    console.error(`✗ 检索命中率低于阈值 ${(minHitRate * 100).toFixed(0)}%`);
    process.exit(1);
  }

  // ioredis 长连接会挂住进程，显式退出
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
