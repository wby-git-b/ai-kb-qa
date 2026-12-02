# 镜像源前缀：国内网络默认走 DaoCloud 加速；海外/内网镜像仓可用
#   docker compose build --build-arg REGISTRY_PREFIX=  （空 = docker.io 官方源）
ARG REGISTRY_PREFIX=docker.m.daocloud.io/

# ===== 依赖层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS deps
WORKDIR /app
# Prisma 引擎二进制走 npmmirror（国内网络 binaries.prisma.sh 不通，不设会卡死在下载）
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

# ===== 构建层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS build
WORKDIR /app
# node:22-slim 无 openssl CLI：Prisma 检测不到会错选 openssl-1.1.x 引擎，运行时报错
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates \
  && rm -rf /var/lib/apt/lists/*
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN npx prisma generate && npm run build

# ===== 运行层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS run
WORKDIR /app
ENV NODE_ENV=production
# migrate deploy 时引擎如需补齐同样走镜像
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./
EXPOSE 3000
# 迁移内置 CREATE EXTENSION vector（0001_init），随后启动服务。
# CMD 用 sh -c 内联而非 entrypoint.sh，规避 Windows 下 .sh 的 CRLF 坑。
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
