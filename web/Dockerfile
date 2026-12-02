# 镜像源前缀：国内网络默认走 DaoCloud 加速；海外/内网镜像仓可用
#   docker compose build --build-arg REGISTRY_PREFIX=  （空 = docker.io 官方源）
ARG REGISTRY_PREFIX=docker.m.daocloud.io/

# ===== 依赖层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS deps
WORKDIR /app
# Prisma 引擎二进制走 npmmirror（国内 binaries.prisma.sh 不通）
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY package.json package-lock.json .npmrc ./
RUN npm ci --no-audit --no-fund

# ===== 构建层 =====
FROM ${REGISTRY_PREFIX}library/node:22-slim AS build
WORKDIR /app
# node:22-slim 无 openssl CLI，Prisma 会错选引擎导致运行时报错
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
ENV PRISMA_ENGINES_MIRROR=https://registry.npmmirror.com/-/binary/prisma
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/prisma ./prisma
COPY --from=build /app/package.json ./
EXPOSE 3000
# 同步 schema（web 版用 db push）后启动；sh -c 内联规避 Windows .sh 的 CRLF 坑
CMD ["sh", "-c", "npx prisma db push --skip-generate && npx next start -p 3000"]
