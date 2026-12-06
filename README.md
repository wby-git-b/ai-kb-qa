# AI 知识库问答（RAG）

个人/团队知识库的 RAG 问答系统：**文档上传 → 解析 → 分块 → 向量化 → 检索 → 带引用的流式回答**。

单架构实现：Next.js App Router 全栈 + 共享纯逻辑核心包，一套代码部署一个服务。

## 在线体验

**http://112.124.7.107:3000**

直接打开即可（首次先注册账号）。不配 `OPENAI_API_KEY` 时走离线 Mock，全链路可演示。

## 定位与目标用户

把**散落的、读不完的文档**变成**一句话问出答案、且可验证**。与直接问通用大模型的本质区别：模型读过你的文档、答案只从你的资料生成、**引用角标可点击回原文高亮**、数据留在自己手里。

| 用户 | 场景 |
|---|---|
| 个人 | 第二大脑：笔记/学习资料/读书摘录随口问 |
| 小团队 | 产品手册、规章制度、客服话术——新人自助、口径统一 |
| 开发者 | 通过 MCP 挂载到 Cursor / pi / Claude Desktop，作为 AI 工具的私有知识源 |
| 企业延伸 | 内部 wiki 问答、客服机器人、培训助手（同一技术栈放大） |

## 架构

```
packages/core/     ← 纯逻辑（零框架依赖，可被 Web / MCP / 脚本复用）
  chunker         定长滑窗分块（带字符偏移量）
  prompt-builder  编号资料块拼装 + 提示注入防护
  embedding       Mock 向量（确定性）+ 余弦相似度
  errors          AppError + 对外错误投影
  env             启动配置校验（fail-fast）
  url-guard       SSRF 防护（IP 段判定 + DNS 结果校验）
  rate-limit      限流策略与窗口 key
  text/normalize  文本归一化

web/               ← Next.js 全栈
  middleware.ts    路由守卫（未登录访问受保护页直接跳登录）
  app/api/*        REST + SSE（AI SDK UIMessage Stream，含检索测试台与用量统计）
  lib/auth/*       cookie 会话：access/refresh 轮换 + 重放检测
  lib/rag/*        pgvector 检索 + 入库流水线
  lib/llm/*        对话 / 向量 provider（OpenAI 兼容 + Mock）
  lib/metrics      进程内 Prometheus 指标（/api/health/metrics）
  lib/pi/*         可选：pi agent 引擎（多轮会话 + 工具白名单）
  mcp/             可选：MCP Server（只读检索能力对外）
  prisma/          schema + 迁移（含 pgvector 扩展与 HNSW 索引）
  test/            Vitest 单测 + integration/ 集成（真实 PG/Redis）
  e2e/             Playwright 端到端（真浏览器用户旅程）
  scripts/eval.ts  RAG 黄金评测
```

## 核心流程

```
上传(txt/md/pdf/网页URL) → 提取正文 → 定长滑窗分块(含偏移量)
  → 向量化 → pgvector 入库(HNSW 余弦索引)

提问 → 向量化 → 余弦 top-k 检索(按用户/知识库隔离 + 分数阈值)
  → 编号资料拼 Prompt → LLM 流式生成 → 引用【n】点击跳原文高亮
```

## 技术要点

- **pgvector**：`vector(1536)` 列在 Prisma 中是 `Unsupported`，读写走原生 SQL（`::vector` 转换、camelCase 列名带双引号）；`CREATE EXTENSION` 与 HNSW 索引固化在迁移里
- **LLM 可插拔**：不配 `OPENAI_API_KEY` 自动走离线 Mock（全链路可演示）；配了任意 OpenAI 兼容网关即切真实模型；向量 provider 可独立选型（`EMBEDDING_PROVIDER=mock` 支持「真实对话 + mock 向量」混跑）
- **三种问答引擎**：`pi`（agent harness，多轮会话 + 工具白名单）/ `agentic`（内置单工具，模型自主决定检索时机与过滤条件）/ `rag`（经典预检索）
- **引用溯源**：分块携带 `[startOffset, endOffset)`，回答中的【n】点击 → 原文查看器滚动定位并高亮
- **文档管理**：批量上传（拖拽 / 多选，带上传进度）、同名替换（同库重传 = 新版本，旧分块清理）、入库失败凭落库原文一键重试（幂等）
- **检索测试台**：不经过 LLM 直接看 top-k 候选与相似度分数，调 Top K / 分数阈值 / 文件名 / 日期过滤，校准召回
- **用量统计**：知识库/文档/分块/会话数据概览 + 运行指标（问答引擎分布、检索命中率、检索耗时 p50/p95），后端同源暴露 Prometheus
- **问答偏好**：引擎（rag / agentic / pi）与 Top K **落库跨设备生效**，聊天页可就地切换（对下一条消息生效），每条回答标注实际引擎（pi 失败降级时以落地为准）；设置页另可改昵称与密码
- **产品化前端**：落地页、Toast、确认对话框、骨架屏、深色模式、loading / error / 404 全局兜底、路由守卫（middleware）
- **鉴权**：cookie 会话；access token 短期 + refresh token 轮换，**旧 token 重放即吊销该用户全部会话**，登出立即失效（服务端可吊销）；另支持 **API Key**（`Authorization: Bearer ak_…`，脚本/CI 程序化访问）：明文仅创建时返回一次、落库只存 sha256，撤销即失效，管理接口仅浏览器会话可达（禁止 key 生 key）
- **协作共享**：知识库按成员共享，三级角色——owner（管库/管成员）、editor（改文档）、viewer（检索问答只读）；按邮箱邀请：已注册用户直接生效，未注册邮箱生成邀请链接（7 天有效、绑定受邀邮箱，注册/登录后自助加入）；成员可自行退出；非成员访问统一 404 不泄露存在性
- **活动痕迹**：知识库级审计时间线——谁建库/改名/上传/替换/删除文档、邀请/入伙/改角色/移除成员，全员可见（协作透明），对象删除后历史仍可读（target 冗余存名）
- **安全基线**：配置缺失/弱密钥启动即失败；网页抓取做 SSRF 校验（拒绝内网/回环/链路本地/云元数据、逐跳校验重定向、响应体限流）；写请求校验同源；统一错误不泄露内部细节
- **稳定性**：Redis 缓存与限流 fail-open；SSE 并发闸门；结构化日志 + requestId
- **会话管理**：删除 / 重命名 / 加载更早消息（游标翻页）；停止生成 / 重新生成 / 复制回答
- **可观测性**：`/api/health/metrics` 暴露 Prometheus 指标（请求量/延迟、检索耗时与命中、入库成败、问答引擎分布），埋点集中在 `withRoute` 与 RAG 链路，标签基数有界
- **数据一致性**：Prisma 迁移（`migrate deploy`），入库重试幂等（先清理旧分块）
- **镜像瘦身**：`output: 'standalone'` 只带 trace 产物 + 独立 Prisma CLI 工具链，运行层不整树拷 node_modules
- **评测驱动**：28 条黄金用例（事实问答 / 多轮追问 / 负例拒答 / 提示注入），输出 `hit@k`、回答关键词命中率、**回答忠实度**（词面引用核对离线跑 + LLM 语义评审 0~2 打分）与负例拒答率；实测 **hit@4 100%（28/28）、词面引用忠实度 97.6%（40/41）、负例拒答 100%、注入阻断 100%**（见 `web/eval/report.md`）；`npm run eval:real` 做真实向量回归；CI 中命中率/忠实度/拒答率多阈值兜底

## 快速开始

### Docker（推荐）

```bash
cp .env.example .env
# 必填：AUTH_SECRET（>=32 字符），compose 会强校验
docker compose up --build
# http://localhost:3000
```

> 一份 `.env.example` 两用：compose 读根目录 `.env` 做变量插值；本地开发复制到 `web/.env` 供 Next 加载。

### 本地开发

```bash
npm install                      # 根目录：npm workspaces 安装 web + packages/core
npm run prisma:generate
cp .env.example web/.env         # Next 从 web/ 读取 .env；必须设置 AUTH_SECRET
npm run prisma:deploy            # 建表 + pgvector 扩展 + HNSW 索引
npm run dev                      # http://localhost:3000
```

需要 PostgreSQL 16 + pgvector 与 Redis；也可只起依赖：

```bash
docker compose up -d postgres redis
```

## 环境变量

| 变量 | 必填 | 说明 |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL（含 pgvector）连接串 |
| `REDIS_URL` | | 默认 `redis://localhost:6379` |
| `AUTH_SECRET` | ✅ | 会话签名密钥，**≥32 字符**；生产禁止示例值，否则启动失败 |
| `ACCESS_TTL_SECONDS` | | access token 有效期，默认 900 |
| `REFRESH_TTL_DAYS` | | refresh token 有效期，默认 7 |
| `OPENAI_API_KEY` | | 留空走 Mock |
| `OPENAI_BASE_URL` | | 任意 OpenAI 兼容网关 |
| `LLM_MODEL` | | 对话模型，默认 `gpt-4o-mini` |
| `EMBEDDING_PROVIDER` | | `mock` / `openai` |
| `EMBEDDING_DIM` | | 固定 `1536`（必须与 `vector(1536)` 一致） |
| `RAG_TOP_K` | | 检索条数，默认 4 |
| `RAG_MIN_SCORE` | | 相似度阈值，低于该值不注入上下文，默认 0 |
| `CHUNK_SIZE` / `CHUNK_OVERLAP` | | 分块参数，默认 1000 / 200 |
| `MAX_UPLOAD_BYTES` | | 上传上限，默认 2MB |
| `FETCH_MAX_BYTES` | | 网页抓取上限，默认 5MB |

## 命令

```bash
npm run dev            # 开发（自动先编译 core）
npm run build          # 生产构建
npm test               # Vitest 单测（纯逻辑，零外部依赖）
npm run typecheck      # 类型检查
npm run eval           # RAG 黄金评测：hit@k + 回答关键词 + 忠实度（词面离线；配 Key 追加 LLM 评审）
npm run eval:real      # 真实向量回归（需 embeddings 授权的网关；不静默降级为 mock）
npm run prisma:deploy  # 应用迁移

# 测试三层（见下节）
npm run test:integration --workspace web   # API 集成（需 docker compose up -d postgres redis）
npm run test:all --workspace web           # 单测 + 集成
npm run build && npm run test:e2e --workspace web   # E2E（Playwright，需先 build）

# 可选：MCP Server（只读检索能力对外，stdio）
KB_USER_EMAIL=you@example.com npm run mcp:serve --workspace web
npm run mcp:smoke --workspace web   # MCP 冒烟
```

## MCP 接入（Cursor / Claude Desktop / pi）

把知识库挂成 AI 编程工具的私有知识源。四步：

1. 注册账号 → 创建知识库 → 上传文档（等入库完成）
2. 启动 MCP Server（stdio）：`KB_USER_EMAIL=你的邮箱 npm run mcp:serve --workspace web`
   （可选 `KB_KNOWLEDGE_BASE_ID=<库id>` 只绑单个库）
3. 在客户端配置 MCP（以 Cursor 为例，`~/.cursor/mcp.json`）：

```json
{
  "mcpServers": {
    "ai-kb-qa": {
      "command": "npx",
      "args": ["tsx", "web/mcp/server.ts"],
      "cwd": "/path/to/ai",
      "env": { "KB_USER_EMAIL": "you@example.com" }
    }
  }
}
```

4. 挂载后**先调 `whoami` 自检身份**——`KB_USER_EMAIL` 配错会静默读到别人的知识库

| 工具 | 作用 |
|---|---|
| `whoami` | 回显绑定的用户与知识库范围（接入后先自检） |
| `ask` | **带引用的问答**（完整 RAG：检索 → 生成），answer 中【n】对应 sources 第 n 项 |
| `search_knowledge` | 语义检索资料片段（支持文件名/日期过滤），带分数与偏移量 |
| `list_documents` | 列出知识库文档（文件名、分块数、入库时间） |
| `read_document` | 按文档 ID 读原文（可指定偏移区间） |

> HTTP 模式（`--http <port>`）仅绑 127.0.0.1 并要求 `MCP_HTTP_TOKEN` Bearer 鉴权；团队共享一个端点需自建反向代理。

## 测试

| 层 | 命令 | 覆盖 | 依赖 |
|---|---|---|---|
| 单测 | `npm test` | core 纯逻辑（分块/提示词/限流/SSRF/会话签名等） | 无，秒级 |
| 集成 | `npm run test:integration` | route handler 全链路：注册/登录/轮换/重放检测、KB 越权隔离、上传解析分块（偏移量还原原文）、pgvector 检索、SSE 问答与引用落库 | 真实 PG（`aikb_test`，自动建库迁移）+ Redis db1 |
| E2E | `npm run test:e2e`（先 `npm run build`） | 真浏览器用户旅程：注册 → 建库 → 上传 → 流式提问 → 引用角标 → 跳原文高亮 → 历史回显；登录/登出/未登录拦截 | `next start` + PG + Redis |

集成与 E2E 均固定 mock LLM + mock 向量，**离线可重复**，数据落在独立的 `aikb_test` 库，不影响开发库。CI 中三层各自成流水线，E2E 失败自动上传 trace 与截图。

## 接口

前缀 `/api`，鉴权走 cookie。

| 方法 | 路径 | 说明 |
|---|---|---|
| POST | `/api/auth/register` `/login` `/refresh` `/logout` | 注册 / 登录 / 轮换 / 登出 |
| GET | `/api/auth/me` | 当前用户 |
| GET/POST | `/api/kb` | 知识库列表 / 创建 |
| GET/PATCH/DELETE | `/api/kb/:id` | 详情（成员可见，带 role）/ 更新 / 删除（后两者仅 owner） |
| GET/POST | `/api/kb/:id/documents` | 文档列表 / 上传（multipart file 或 `url`；editor 及以上；同名替换） |
| GET/DELETE | `/api/kb/:id/documents/:docId` | 文档详情（含分块）/ 删除（删除需 editor 及以上） |
| POST | `/api/kb/:id/documents/:docId/retry` | 入库失败重试（凭落库原文重跑，幂等） |
| GET/POST | `/api/kb/:id/members` | 成员列表 / 邀请成员（邀请仅 owner；未注册邮箱生成邀请链接） |
| PATCH/DELETE | `/api/kb/:id/members/:memberId` | 改角色（owner）/ 移除（owner 或本人退出） |
| GET | `/api/kb/:id/invites` | 待接受邀请列表（仅 owner，含可复制链接） |
| DELETE | `/api/kb/:id/invites/:inviteId` | 撤销邀请（仅 owner） |
| GET/POST | `/api/invites/:token` | 邀请预览（公开）/ 接受邀请（需受邀邮箱登录） |
| GET | `/api/kb/:id/activities` | 知识库动态时间线（全员可见，`?limit=&before=` 游标翻页） |
| GET/POST | `/api/keys` | API Key 列表 / 创建（仅浏览器会话，明文只回一次） |
| DELETE | `/api/keys/:keyId` | 撤销 API Key（即刻 401） |
| GET/POST | `/api/conversations` | 会话列表 / 创建 |
| GET/DELETE | `/api/conversations/:id` | 会话详情（`?limit=` 取最近消息）/ 删除 |
| POST | `/api/chat` | **流式问答**（UIMessage Stream，`mode`: `pi`/`agentic`/`rag`） |
| GET | `/api/health` | 依赖健康（异常 503） |
| GET | `/api/health/live` | 存活探针 |
| GET | `/api/health/ready` | 就绪探针（DB + pgvector + Redis） |
| GET | `/api/health/metrics` | Prometheus 指标（文本格式） |

错误统一为 `{ error, code, details? }`；5xx 只返回通用文案，细节进结构化日志。

## 目录

```
├── packages/core/          # 共享纯逻辑（编译到 dist）
├── web/                    # Next.js 全栈
│   ├── app/                # 页面 + API Routes
│   ├── lib/                # auth / rag / llm / pi / parse / 基建
│   ├── mcp/                # MCP Server（可选）
│   ├── prisma/             # schema + migrations
│   ├── scripts/            # eval / fixtures / mcp-smoke
│   ├── test/               # Vitest
│   └── eval/report.md      # 评测报告
├── Dockerfile              # 多阶段构建（含 openssl，Prisma 引擎需要）
└── docker-compose.yml      # app + postgres(pgvector) + redis
```

## 测试与评测

- 单元测试：分块偏移量、Prompt 截断、Mock 向量相似度、配置校验、SSRF（IPv4/IPv6/IPv4-mapped/十进制写法）、限流窗口、refresh 轮换与重放
- 迁移验证：CI 在真实 pgvector 上跑 `migrate deploy`，断言扩展与 HNSW 索引存在
- RAG 评测：`web/scripts/fixtures.ts` 固定文档 + 28 条用例（含多轮/负例/注入），输出 `web/eval/report.md`

## 环境要求

Node ≥ 20.11；PostgreSQL 16 + pgvector；Redis。
