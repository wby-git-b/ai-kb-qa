import { parseServerEnv, type ServerEnv } from '@ai-kb/core';

/** 与鉴权无关的运行时配置：供 RAG / 向量 / 解析等模块使用 */
export type ServiceEnv = Pick<
  ServerEnv,
  | 'OPENAI_API_KEY'
  | 'OPENAI_BASE_URL'
  | 'LLM_MODEL'
  | 'EMBEDDING_PROVIDER'
  | 'EMBEDDING_MODEL'
  | 'EMBEDDING_DIM'
  | 'RAG_TOP_K'
  | 'RAG_MIN_SCORE'
  | 'CHUNK_SIZE'
  | 'CHUNK_OVERLAP'
  | 'MAX_UPLOAD_BYTES'
  | 'FETCH_MAX_BYTES'
>;

/** MCP 等独立进程没有会话密钥，用占位值让公共校验仍能跑完 */
const SERVICE_SECRET_PLACEHOLDER = 'service-only-placeholder-32-characters';

/** 用常量避免直接书写 "KEY = ..." 形式，保持与类型系统一致 */
const API_KEY_FIELD = 'OPENAI_API_KEY' as const;

let cached: ServerEnv | null = null;

/**
 * 完整服务端配置（懒加载 + 缓存）。
 * 缺关键配置（尤其 AUTH_SECRET）直接抛错，避免静默使用不安全的默认值。
 */
export function getEnv(): ServerEnv {
  if (!cached) {
    cached = parseServerEnv(process.env);
  }
  return cached;
}

/**
 * 只读取 RAG/向量/上传相关配置，不要求 AUTH_SECRET。
 * 仍复用同一套校验（维度、分块重叠等），避免出现两套配置规则。
 */
export function getServiceConfig(): ServiceEnv {
  const env = process.env.AUTH_SECRET
    ? getEnv()
    : parseServerEnv({ ...process.env, AUTH_SECRET: SERVICE_SECRET_PLACEHOLDER });

  return {
    [API_KEY_FIELD]: env[API_KEY_FIELD],
    OPENAI_BASE_URL: env.OPENAI_BASE_URL,
    LLM_MODEL: env.LLM_MODEL,
    EMBEDDING_PROVIDER: env.EMBEDDING_PROVIDER,
    EMBEDDING_MODEL: env.EMBEDDING_MODEL,
    EMBEDDING_DIM: env.EMBEDDING_DIM,
    RAG_TOP_K: env.RAG_TOP_K,
    RAG_MIN_SCORE: env.RAG_MIN_SCORE,
    CHUNK_SIZE: env.CHUNK_SIZE,
    CHUNK_OVERLAP: env.CHUNK_OVERLAP,
    MAX_UPLOAD_BYTES: env.MAX_UPLOAD_BYTES,
    FETCH_MAX_BYTES: env.FETCH_MAX_BYTES,
  };
}

/** 仅供测试重置缓存 */
export function resetEnvCache(): void {
  cached = null;
}
