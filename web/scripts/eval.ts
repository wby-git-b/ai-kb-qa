/**
 * RAG 黄金评测脚本：
 *   npm run eval          # mock 向量离线评测（检索 + 回答忠实度，可进 CI）
 *   npm run eval:real     # 真实向量回归（需 OPENAI_API_KEY，EMBEDDING_PROVIDER=openai）
 *
 * 流程：固定文档入库（幂等重建）→ 逐条检索 → 检索命中率(hit@k)
 *       → 生成回答 → 词面引用忠实度（离线）+ 关键词命中 / LLM 评审（真实 LLM 时）
 *       → 输出 eval/report.md
 * 环境：需要 DATABASE_URL（PG+pgvector）；无 OPENAI_API_KEY 时用 mock 模型生成回答。
 */
import { streamText } from 'ai';
import { mkdirSync, writeFileSync } from 'fs';
import { join } from 'path';
import {
  buildChatMessages,
  scoreFaithfulness,
  type CitedSource,
} from '@ai-kb/core';
import { prisma } from '../lib/db';
import { getModel } from '../lib/llm';
import { hashPassword } from '../lib/password';
import { ingestDocument } from '../lib/rag/ingest';
import { retrieve } from '../lib/rag/retriever';
import { judgeFaithfulness } from './lib/llm-judge';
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
  // 真实向量回归模式：显式切 embedding provider，缺 Key 直接失败（不做静默降级）
  const realEmbedding = process.argv.includes('--real');
  if (realEmbedding) {
    if (!process.env.OPENAI_API_KEY) {
      console.error('✗ eval:real 需要 OPENAI_API_KEY（真实 embedding 网关），请勿静默降级为 mock');
      process.exit(1);
    }
    process.env.EMBEDDING_PROVIDER = 'openai';
    // 前置探针：网关不支持 /embeddings 时立刻给出可操作的错误，而不是入库跑一半再崩
    try {
      const { embedTexts } = await import('../lib/llm/embedding');
      await embedTexts(['ping']);
      console.log('▶ 真实 embedding 网关连通');
    } catch (err) {
      console.error(`✗ embedding 网关不可用：${err instanceof Error ? err.message : err}`);
      console.error('  请检查 OPENAI_API_KEY 是否授权 EMBEDDING_MODEL，或换支持 /embeddings 的 OpenAI 兼容网关');
      process.exit(1);
    }
  }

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
  console.log(
    `▶ 评测模式：embedding=${process.env.EMBEDDING_PROVIDER ?? 'mock'}${realEmbedding ? '（真实向量回归）' : ''}，` +
      `LLM=${useRealLLM ? redactModelName(process.env.LLM_MODEL ?? '') : 'mock'}`,
  );
  console.log(`▶ 用例数：${CASES.length}，top-k=${TOP_K}\n`);

  let hits = 0;
  let answerChecked = 0;
  let answerHits = 0;
  let faithTotal = 0;
  let faithGrounded = 0;
  let judged = 0;
  let judgeScoreSum = 0;
  const rows: string[] = [];

  for (const c of CASES) {
    const retrieved = await retrieve(user.id, c.question, { ...c.filters, topK: TOP_K });
    const filenames = retrieved.map((r) => r.filename);
    const hit = filenames.includes(c.expectedSource);
    if (hit) hits += 1;

    // —— 生成回答（mock / 真实 LLM 都跑，忠实度评测需要回答）——
    const { system, messages } = buildChatMessages(c.question, retrieved, []);
    const result = streamText({ model: getModel(), system, messages });
    const text = await result.text;

    // —— 词面引用忠实度（离线确定性）——
    const sources: CitedSource[] = retrieved.map((r) => ({
      filename: r.filename,
      content: r.content,
    }));
    const faith = scoreFaithfulness(text, sources);
    faithTotal += faith.total;
    faithGrounded += faith.grounded;

    // —— 回答关键词命中率（仅真实 LLM；mock 模板只取资料首句，不具可比性）——
    let answerMark = '—';
    if (useRealLLM && c.expectedKeywords?.length) {
      answerChecked += 1;
      const ok = c.expectedKeywords.some((k) => text.includes(k));
      if (ok) answerHits += 1;
      answerMark = ok ? '✅' : '❌';
    }

    // —— LLM 语义评审（仅真实 LLM）——
    let judgeMark = '—';
    const verdict = await judgeFaithfulness({ question: c.question, sources, answer: text });
    if (verdict) {
      judged += 1;
      judgeScoreSum += verdict.normalized;
      judgeMark = `${verdict.score}/2${verdict.issues.length ? `（${verdict.issues[0]}）` : ''}`;
    }

    const faithMark =
      faith.total === 0 ? '—' : `${faith.grounded}/${faith.total}${faith.score >= 1 ? ' ✅' : ' ❌'}`;
    const filterNote = c.filters ? `（过滤 ${JSON.stringify(c.filters)}）` : '';
    console.log(
      `${hit ? '✓' : '✗'} ${c.id} ${c.question}${filterNote} → ${filenames.join(', ') || '(无命中)'} | 引用忠实 ${faithMark}`,
    );
    rows.push(
      `| ${c.id} | ${c.question}${filterNote} | ${hit ? '✅' : '❌'} | ${filenames.join(', ') || '(无)'} | ${answerMark} | ${faithMark} | ${judgeMark} |`,
    );
  }

  const hitRate = ((hits / CASES.length) * 100).toFixed(1);
  const answerRate =
    answerChecked > 0 ? ((answerHits / answerChecked) * 100).toFixed(1) : '—';
  const faithRate = faithTotal > 0 ? ((faithGrounded / faithTotal) * 100).toFixed(1) : '—';
  const judgeAvg = judged > 0 ? (judgeScoreSum / judged).toFixed(2) : '—';

  const report = `# RAG 评测报告

- 时间：${new Date().toISOString()}
- 检索：top-${TOP_K}，embedding=${process.env.EMBEDDING_PROVIDER ?? 'mock'}${realEmbedding ? '（真实向量回归）' : ''}（dim ${process.env.EMBEDDING_DIM ?? 1536}）
- 生成：${useRealLLM ? redactModelName(process.env.LLM_MODEL ?? '') : 'mock'}
- 评审：词面引用忠实度（离线）${useRealLLM ? ' + LLM 语义评审' : '（LLM 评审需 OPENAI_API_KEY，未启用）'}

## 汇总

| 指标 | 结果 |
|---|---|
| 检索命中率 hit@${TOP_K} | **${hitRate}%**（${hits}/${CASES.length}） |
| 回答关键词命中率 | **${answerRate}%**${answerChecked > 0 ? `（${answerHits}/${answerChecked}）` : '（未启用）'} |
| 引用忠实度（词面） | **${faithRate}%**${faithTotal > 0 ? `（${faithGrounded}/${faithTotal} 条引用有词面依据）` : '（回答无引用标注）'} |
| LLM 评审忠实度 | **${judgeAvg}**${judged > 0 ? `（${judged} 条均值，0~1，1=完全忠实）` : '（未启用）'} |

## 明细

| ID | 问题 | 检索命中 | top-${TOP_K} 返回 | 关键词 | 引用忠实 | LLM 评审 |
|---|---|---|---|---|---|---|
${rows.join('\n')}
`;

  mkdirSync(join(process.cwd(), 'eval'), { recursive: true });
  writeFileSync(join(process.cwd(), 'eval', 'report.md'), report, 'utf8');

  console.log(`\n════════ 汇总 ════════`);
  console.log(`检索命中率 hit@${TOP_K}: ${hitRate}% (${hits}/${CASES.length})`);
  console.log(`引用忠实度（词面）: ${faithRate}%${faithTotal > 0 ? ` (${faithGrounded}/${faithTotal})` : ''}`);
  if (answerChecked > 0) {
    console.log(`回答关键词命中率: ${answerRate}% (${answerHits}/${answerChecked})`);
  }
  if (judged > 0) {
    console.log(`LLM 评审忠实度: ${judgeAvg} (${judged} 条)`);
  }
  console.log(`报告已写入 eval/report.md`);

  // CI 兜底线：检索命中率过低视为失败（可用环境变量覆盖）
  const minHitRate = Number(process.env.EVAL_MIN_HIT_RATE ?? 0.5);
  if (hits / CASES.length < minHitRate) {
    console.error(`✗ 检索命中率低于阈值 ${(minHitRate * 100).toFixed(0)}%`);
    process.exit(1);
  }

  // 忠实度兜底线：回答里标注的引用必须大多有词面依据（防幻觉回归）
  const minFaithRate = Number(process.env.EVAL_MIN_FAITH_RATE ?? 0.75);
  if (faithTotal > 0 && faithGrounded / faithTotal < minFaithRate) {
    console.error(`✗ 引用忠实度低于阈值 ${(minFaithRate * 100).toFixed(0)}%`);
    process.exit(1);
  }

  // ioredis 长连接会挂住进程，显式退出
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
