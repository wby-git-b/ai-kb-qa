# AI 知识库问答（RAG）— 同一选题,两种架构实现

个人知识库 RAG 问答系统:**文档上传 → 解析 → 分块 → 向量化 → 检索 → 流式生成(带引用溯源)**。
本仓库包含两个完整实现,可对比"分层单体后端"与"全栈一体"两种架构的取舍:

| | [`web/`](web/) **Next.js 全栈版**(主线) | 根目录 **NestJS 工程版** |
|---|---|---|
| 形态 | Next.js 16 + React 19,UI/API 同项目 | NestJS 10 分层单体 + REST API |
| LLM 编排 | Vercel AI SDK v7(`streamText`/`useChat`) | 手写 OpenAI 兼容 Provider(可插拔 + Mock) |
| 流式 | UIMessage Stream(useChat 一等公民) | 手写 SSE 帧(meta/token/done/error) |
| 鉴权 | cookie JWT(jose + bcrypt) | Bearer JWT + refresh 轮换/重放检测 |
| 文档解析 | txt / md / **pdf / 网页 URL** | txt / md |
| 引用溯源 | 【n】角标点击 → **原文查看器高亮跳转** | 引用来源 snippet |
| 测试 | —(待补) | Jest 43 条(单测 + supertest e2e) |

## 核心流程

```
上传(txt/md/pdf/网页URL) → 提取正文 → 定长滑窗分块(含字符偏移量)
  → 向量化 → pgvector 入库(HNSW 索引)
提问 → 向量化 → 余弦 top-k 检索(按用户/知识库隔离)
  → 编号资料拼 Prompt → LLM 流式生成 → 引用【n】可点击跳原文
```

## 快速开始

### web/ 全栈版

```bash
cd web
npm install
cp .env.example .env        # 配置 DATABASE_URL / REDIS_URL，可选配 OPENAI_API_KEY
npx prisma db push          # 建表 + pgvector 列（需本地 PG 16 + pgvector，或 docker compose up postgres redis）
npm run dev                 # http://localhost:3000
```

不配 `OPENAI_API_KEY` 时自动走 **离线 Mock 模型**(模板流式回答),全链路可演示;配置任意 OpenAI 兼容网关即切真实模型。

### NestJS 工程版

```bash
npm install
cp .env.example .env
npx prisma migrate deploy   # 建表 + pgvector 扩展 + HNSW 索引
npm run dev
# 或全套容器：docker compose up --build   （app + postgres(pgvector) + redis）
```

接口前缀 `/api`,SSE 问答协议与冒烟示例见下方附录;`/health` 健康检查免登录。

## 技术要点(两版通用)

- **pgvector**:`vector(1536)` 列在 Prisma 中是 `Unsupported`,读写走原生 SQL(`::vector` 转换、camelCase 列名带双引号);HNSW 余弦索引启动时幂等创建
- **LLM 可插拔**:接口 + DI/工厂封装;有 Key 走 OpenAI 兼容 `/chat/completions`(stream) + `/embeddings`,无 Key 走 Mock;向量 provider 可独立选型(`EMBEDDING_PROVIDER=mock`)——仅授权对话模型的网关可"真实对话 + mock 向量"混跑
- **引用溯源**:分块携带 `[startOffset, endOffset)`,回答引用角标点击 → 原文查看器滚动定位 + 高亮
- **工具调用(agentic RAG)**:web 版在真实模型下由 LLM 通过 `search_knowledge` 工具**自主决定检索时机与过滤条件**(文件名/日期范围),多次检索后作答;Mock 模型自动降级为经典预检索
- **评测驱动迭代**:`web/scripts/eval.ts` + 21 条黄金用例(固定文档 + 期望来源 + 关键词),输出检索命中率 hit@k 与回答关键词命中率,报告见 `web/eval/report.md`;CI 中作为兜底门槛
- **工程细节**:Redis 缓存/限流(fail-open)、DTO 白名单校验、统一异常结构、多阶段 Docker 镜像、GitHub Actions 三流水线(单测/构建/评测)、国内网络适配(`REGISTRY_PREFIX` 镜像前缀、`PRISMA_ENGINES_MIRROR` Prisma 引擎镜像)

## 目录结构

```
├── web/                  # Next.js 全栈版（App Router + AI SDK）
│   ├── app/              # 页面 + API Routes（chat/kb/documents/conversations/auth）
│   ├── lib/              # rag(chunker/prompt/retriever/ingest) · llm · auth · redis · parse
│   ├── scripts/          # 黄金评测集(fixtures) + eval 脚本
│   ├── eval/report.md    # 评测报告（检索命中率/回答命中率）
│   ├── Dockerfile        # 多阶段镜像
│   └── prisma/           # schema（含溯源偏移量列）
├── src/                  # NestJS 工程版（auth/kb/rag/chat/llm/prisma/redis 模块）
├── prisma/               # 迁移 SQL（含 CREATE EXTENSION vector + HNSW）
├── test/                 # NestJS e2e（supertest，含 SSE 帧断言）
├── .github/workflows/    # CI：单测 + 构建 + RAG 评测三流水线
└── docker-compose.yml    # NestJS 版三容器编排
```

## 附录:NestJS 版 REST + SSE 接口

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` `/login` `/refresh` `/logout` | 认证(refresh 轮换 + 重放检测) |
| POST/GET | `/api/kb` | 知识库 CRUD |
| POST | `/api/kb/:id/documents` | 文档上传(multipart .txt/.md ≤2MB) |
| POST | `/api/conversations/:id/ask` | **SSE 流式问答**,事件 `meta/token/done/error` |

SSE 客户端用 `fetch` + `ReadableStream`(`EventSource` 无法带 Bearer 头):

```js
const res = await fetch('/api/conversations/' + id + '/ask', {
  method: 'POST',
  headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
  body: JSON.stringify({ question: '如何上传文档？' }),
});
const reader = res.body.getReader(); // 逐帧解析 event: meta/token/done/error
```

## 环境要求

Node ≥ 20.11;PostgreSQL 16 + pgvector、Redis(或 Docker 一键起)。
