import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { getEnv } from '../env';

/**
 * 为 pi-ai 生成 models.json：把我们自己的 OpenAI 兼容网关注册为自定义 provider。
 * apiKey 用 "$OPENAI_API_KEY" 环境变量插值（pi 原生支持），不落明文。
 */
export function writeModelsConfig(): string {
  const env = getEnv();
  const config = {
    providers: {
      'kb-gateway': {
        name: 'KB LLM Gateway',
        baseUrl: env.OPENAI_BASE_URL,
        apiKey: '$OPENAI_API_KEY',
        api: 'openai-completions',
        authHeader: true,
        models: [
          {
            id: env.LLM_MODEL,
            name: 'KB Chat Model',
            // 不开 reasoning 声明：避免 pi 向网关发送 thinking 采样参数
            reasoning: false,
            contextWindow: 128000,
            maxTokens: 8192,
          },
        ],
      },
    },
  };
  const path = join(tmpdir(), `ai-kb-pi-models-${process.pid}.json`);
  writeFileSync(path, JSON.stringify(config, null, 2), 'utf8');
  return path;
}

/** 带自定义网关的 ModelRuntime（含 pi 内置 provider 目录） */
export async function createKbModelRuntime(): Promise<ModelRuntime> {
  return ModelRuntime.create({ modelsPath: writeModelsConfig() });
}

/** 解析我们网关上的目标模型 */
export async function resolveKbModel() {
  const env = getEnv();
  const runtime = await createKbModelRuntime();
  const model = runtime.getModel('kb-gateway', env.LLM_MODEL);
  if (!model) {
    throw new Error(`pi ModelRuntime 未找到模型 kb-gateway/${env.LLM_MODEL}`);
  }
  return { runtime, model };
}
