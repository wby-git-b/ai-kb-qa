# AGENTS.md — AI 协作者须知

RAG 知识库问答（产品/接口/部署文档见 [README](README.md)）。本文件只沉淀**动手前必须知道的约定与坑**，与 README 不重复。

## 架构

- npm workspaces：`packages/core`（纯逻辑，零框架依赖）+ `web/`（Next.js 16 全栈）
- **改完 core 必须 `npm run build --workspace @ai-kb/core`**——web 从 `dist/` 引用，不重新构建改动**静默不生效**
- `web/AGENTS.md` 是 `next dev` 自动生成的 Next.js 规则块，不要删（下次 dev 会再生成）

## 命令速查

| 用途 | 命令 | 依赖 |
|---|---|---|
| 开发 | `npm run dev` | — |
| 单测 | `npm test` | 无（纯逻辑，秒级） |
| 类型检查 | `npm run typecheck`（自动先 build core） | — |
| 集成测试 | `npm run test:integration` | `docker compose up -d postgres redis`（数据落 `aikb_test` 库，自动建） |
| E2E | `npm run build && npm run test:e2e` | 同上 + 构建产物 |
| RAG 评测 | `npm run eval` → `web/eval/report.md` | 无（mock 模型，28 用例离线可跑） |
| 迁移 | `npm run prisma:deploy` | PG |

## 测试与评测约定

- 改动面小至少跑单测 + 受影响的集成 spec；改流式/聊天链路必跑 chat 相关集成
- 集成与 E2E 固定 mock LLM + mock 向量，离线可重复；文档入库是**异步**的（PROCESSING → READY），断言前先 `waitForDocSettled`
- API 错误契约是 `{ error, code, details? }`：`code` 与 `details.fields` 形状被测试锁定，改前先看断言
- 改评测（`web/scripts/fixtures.ts` / `eval.ts`）后跑 `npm run eval` 确认全绿，报告提交进仓

## 数据层

- pgvector：`vector(1536)` 列在 Prisma 里是 `Unsupported`，读写走原生 SQL；**camelCase 列名要带双引号**（如 `"startOffset"`）
- schema 变更走 `prisma migrate`（迁移里固化了 `CREATE EXTENSION vector` + HNSW 索引）；Docker 镜像启动时自动 `migrate deploy`
- 不配 `OPENAI_API_KEY` 自动走离线 Mock——本地/CI 不需要真实 Key，全链路可演示

## 安全红线（本仓是公开仓）

- 历史已脱敏：内部域名、真实 API Key、内网镜像源**只允许**出现在 gitignore 的 `.env` 里，绝不能进提交
- git 提交用仓库已配置的 local 身份，不要改 `user.name`/`user.email`；**只推 main**（`git push origin main`，禁用 `--all`）
- 配置模板看 `.env.example`：本地开发放 `web/.env`，compose 用根 `.env`

## Windows 本机坑（实测踩过）

- 控制台中文"乱码"多是 GBK 显示问题：**校验中文 API 响应 / 读中文文件给 python 加 `PYTHONUTF8=1`**（默认 GBK 解码会抛 surrogate 或假性乱码）
- curl 带中文文件名/中文参数会 GBK 编码错乱：用 ASCII 文件名，或走 Playwright / `--data-binary @`
- 判定数据问题以落盘字节为准，别信控制台渲染

## 易踩的实现细节

- 流式问答是 AI SDK v7：文本增量在 `TextStreamPart` 里叫 `chunk.text`，在 `UIMessageChunk` 里叫 `delta`，别混
- 「重新生成」复用末条 user message（`trigger: 'regenerate-message'`），落库有 `persistOnce` 防重，别绕开
- 检索是向量 + 关键词双通道 RRF 融合（`web/lib/rag/retriever.ts`）；多轮追问先过 `rewriteForRetrieval` 补全指代
- 权限判断统一走 `web/lib/kb-scope.ts` / `requireKbAccess`：非成员一律 404，不泄露资源存在性
