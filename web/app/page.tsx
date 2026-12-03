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
      </section>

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
