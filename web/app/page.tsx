import Link from 'next/link';
import { getSessionUser } from '@/lib/auth';

const FEATURES = [
  {
    title: '引用溯源',
    body: '回答中的每个【n】角标都可点击，跳回原文段落并高亮定位——答案可验证，不是黑盒。',
  },
  {
    title: '三种问答引擎',
    body: '经典预检索 RAG、模型自主检索的 agentic、以及 pi agent harness 多轮工具调用，按场景切换。',
  },
  {
    title: '团队协作',
    body: '知识库按成员共享，owner / editor / viewer 三级角色，邀请即用，非成员不可见。',
  },
  {
    title: 'MCP 对外',
    body: '知识库可作为 MCP Server 挂载到 Cursor / Claude Desktop，成为 AI 工具的私有知识源。',
  },
  {
    title: '评测驱动',
    body: '黄金用例集 + hit@k / 关键词命中 / 回答忠实度离线评测，CI 双阈值兜底，质量可回归。',
  },
  {
    title: '安全基线',
    body: '会话轮换与重放检测、SSRF 防护、同源校验、限流与并发闸门，配置缺失启动即失败。',
  },
];

const STEPS = ['上传文档', '解析分块', '向量化入库', '提问检索', '流式回答', '引用回跳原文'];

/** 评测实测数字（web/eval/report.md，22 条黄金用例）——门面最硬的证据 */
const METRICS = [
  { value: '100%', label: '检索命中 hit@4', detail: '22 / 22 条黄金用例' },
  { value: '94.7%', label: '引用词面忠实度', detail: '36 / 38 条引用有词面依据' },
  { value: '0.95', label: 'LLM 语义评审', detail: '22 条均值（0~1，1=完全忠实）' },
];

export default async function LandingPage() {
  const user = await getSessionUser();

  return (
    <div className="landing">
      <section className="hero">
        <h1>把读不完的文档，变成一句话问出答案</h1>
        <p>
          上传产品手册、制度文件、学习笔记——模型只根据你的资料回答，
          每个结论都能点回原文验证。数据留在自己手里。
        </p>
        <div className="cta">
          {user ? (
            <Link className="btn" href="/kb">进入控制台</Link>
          ) : (
            <>
              <Link className="btn" href="/register">免费开始</Link>
              <Link className="btn secondary" href="/login">已有账号，登录</Link>
            </>
          )}
        </div>
        {!user && (
          <p className="hero-hint">
            想先看效果？<Link href="/login?demo=1">试用演示账号</Link>，或直接注册——Mock
            模式不配 Key 也能全链路体验。
          </p>
        )}
      </section>

      {/* 产品示意：回答 + 引用角标 + 原文高亮——核心差异化一图讲清 */}
      <section className="demo-mock" aria-label="产品示意图">
        <div className="demo-pane demo-chat">
          <div className="demo-pane-title">对话</div>
          <div className="demo-q">报销单最晚什么时候提交？</div>
          <div className="demo-a">
            报销单须在每月 25 日前提交，逾期顺延至下月处理
            <span className="demo-cite">1</span>。金额超过 5000 元需部门总监审批
            <span className="demo-cite">2</span>。
          </div>
          <div className="demo-sources">
            <span>
              <span className="demo-cite">1</span> 报销制度.md
            </span>
            <span>
              <span className="demo-cite">2</span> 报销制度.md
            </span>
          </div>
        </div>
        <div className="demo-arrow" aria-hidden="true">
          →
        </div>
        <div className="demo-pane demo-doc">
          <div className="demo-pane-title">原文定位</div>
          <div className="demo-doc-name">报销制度.md</div>
          <p>
            ……<mark>报销单须在每月 25 日前提交，逾期顺延至下月处理。</mark>差旅住宿标准为每人每天
            400 元，超标部分自理……
          </p>
        </div>
      </section>
      <p className="demo-caption">点击回答中的【n】角标，直接跳转原文段落并高亮——答案可验证。</p>

      <div className="metric-strip">
        {METRICS.map((m) => (
          <div key={m.label} className="metric">
            <div className="metric-value">{m.value}</div>
            <div className="metric-label">{m.label}</div>
            <div className="metric-detail">{m.detail}</div>
          </div>
        ))}
      </div>
      <p className="metric-caption">
        评测口径：22 条黄金用例离线评测（embedding=mock），<code>npm run eval</code> 可复现；真实向量回归
        <code> npm run eval:real</code>。
      </p>

      <div className="flow-steps">
        {STEPS.map((step, i) => (
          <span key={step} style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {i > 0 && <span className="arrow">→</span>}
            <span className="step">{step}</span>
          </span>
        ))}
      </div>

      <div className="feature-grid">
        {FEATURES.map((f) => (
          <div key={f.title} className="card">
            <h2>{f.title}</h2>
            <p>{f.body}</p>
          </div>
        ))}
      </div>

      <section className="card" style={{ textAlign: 'center' }}>
        <h2 style={{ color: 'var(--text)', fontSize: 16 }}>适合谁用</h2>
        <p className="muted" style={{ maxWidth: 640, margin: '0 auto', lineHeight: 1.9 }}>
          个人：第二大脑——笔记、读书摘录随口问。
          小团队：产品手册、规章制度、客服话术——新人自助、口径统一。
          开发者：通过 MCP 挂载到 AI 编程工具，作为私有知识源。
        </p>
      </section>

      <div className="foot">Next.js 全栈 · pgvector 检索 · 流式问答 · 引用溯源</div>
    </div>
  );
}
