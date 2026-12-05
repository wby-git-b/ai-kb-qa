# 镜像源前缀：国内网络默认走 DaoCloud 加速；海外/内网镜像仓可用
#   docker build --build-arg REGISTRY_PREFIX= .   （空 = docker.io 官方源）
ARG REGISTRY_PREFIX=docker.m.daocloud.io/

# ===== 依赖层 =====
# 仓库是 npm workspaces：根 lockfile 统一管理 web 与 packages/core
FROM ${REGISTRY_PREFIX}library/node:22-slim AS deps
WORKDIR /app
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY package.json package-lock.json ./
COPY web/package.json ./web/
# core 的源码/tsconfig 很小，一起拷入以满足 workspace 的 prepare
COPY packages/core ./packages/core
# --ignore-scripts：Prisma generate 在构建层显式执行
RUN npm ci --ignore-scripts --no-audit --no-fund

# ===== 构建层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS build
WORKDIR /app
# node:22-slim 无 openssl CLI：Prisma 检测不到会错选 openssl-1.1.x 引擎，运行时报错
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY packages ./packages
COPY web ./web
# 先编译共享包，再生成 Prisma Client，最后构建 Next（output: standalone → web/.next/standalone）
RUN npm run build:core --workspace web \
  && npm run prisma:generate --workspace web \
  && npm run build --workspace web
# prisma migrate CLI：standalone 不会把 CLI 打进应用依赖，单独装一份干净工具链供启动迁移
RUN npm install --prefix /opt/prisma-cli --no-audit --no-fund prisma@6.19.3

# ===== 运行层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
# 运行层同样需要 openssl：否则 Prisma 会误判为 openssl-1.1.x，找不到引擎
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# standalone 产物：server.js + trace 到的精简 node_modules（monorepo 下保留 web/ 子路径）
COPY --chown=node:node --from=build /app/web/.next/standalone ./
COPY --chown=node:node --from=build /app/web/.next/static ./web/.next/static
# Prisma 运行时（生成产物 trace 可能不全）+ schema/迁移文件 + 独立 CLI
COPY --chown=node:node --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --chown=node:node --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --chown=node:node --from=build /app/web/prisma ./web/prisma
COPY --chown=node:node --from=build /opt/prisma-cli /opt/prisma-cli
# serverExternalPackages 的原生/WASM 产物显式带上，避免 trace 漏包
COPY --chown=node:node --from=build /app/node_modules/@earendil-works ./node_modules/@earendil-works
COPY --chown=node:node --from=build /app/node_modules/quickjs-wasi ./node_modules/quickjs-wasi
COPY --chown=node:node --from=build /app/node_modules/unpdf ./node_modules/unpdf
USER node
WORKDIR /app/web
EXPOSE 3000
# 迁移内置 CREATE EXTENSION vector + HNSW 索引；使用 migrate deploy 保证与代码一致
# exec 让 node 顶替 sh 成为 PID 1：docker stop 的 SIGTERM 才能直达进程，优雅停机生效
CMD ["sh", "-c", "node /opt/prisma-cli/node_modules/prisma/build/index.js migrate deploy && exec node server.js"]
