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
# 先编译共享包，再生成 Prisma Client，最后构建 Next
RUN npm run build:core --workspace web \
  && npm run prisma:generate --workspace web \
  && npm run build --workspace web
# 瘦身：删掉构建缓存与 devDependencies（运行只需要 next + prisma + 生产依赖）
RUN rm -rf web/.next/cache \
  && npm prune --omit=dev --ignore-scripts --no-audit --no-fund

# ===== 运行层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
# 运行层同样需要 openssl：否则 Prisma 会误判为 openssl-1.1.x，找不到引擎
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
# 用 --chown 一步到位：单独的 RUN chown -R 会把整个 /app 复制成新层，镜像体积翻倍
COPY --chown=node:node --from=build /app/node_modules ./node_modules
COPY --chown=node:node --from=build /app/packages ./packages
COPY --chown=node:node --from=build /app/web ./web
COPY --chown=node:node --from=build /app/package.json ./
USER node
WORKDIR /app/web
EXPOSE 3000
# 迁移内置 CREATE EXTENSION vector + HNSW 索引；使用 migrate deploy 保证与代码一致
CMD ["sh", "-c", "npx prisma migrate deploy && npx next start -p 3000"]
