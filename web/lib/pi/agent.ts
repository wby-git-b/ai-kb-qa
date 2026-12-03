import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
} from '@earendil-works/pi-coding-agent';
import { SourceRefCollector, type ChatTurn, type SourceRef } from '@ai-kb/core';
import { getEnv } from '../env';
import { resolveKbModel } from './config';
import { createKbSystemPromptExtension, createKbTools } from './extension';
import { acquireSessionManager, piSessionCacheKey } from './session-cache';

export interface RunPiAgentParams {
  userId: string;
  /** 所属会话；决定 pi 上下文归属，必须参与缓存 key，否则不同会话会串上下文 */
  conversationId: string;
  /** 会话绑定的知识库；不传则检索该用户全部知识库 */
  knowledgeBaseId?: string;
  question: string;
  /** 仅在 SessionManager 缓存未命中（如服务重启）时并入 prompt 做历史补偿 */
  history: ChatTurn[];
  topK?: number;
  signal?: AbortSignal;
  onTextDelta: (delta: string) => void;
}

export interface RunPiAgentResult {
  text: string;
  sources: SourceRef[];
}

/**
 * pi 的 SessionManager 按 (用户, 知识库, 会话) 缓存（见 session-cache）：
 * 复用同一个 in-memory 会话树 = pi 原生多轮上下文（比把历史拼进 prompt 干净）。
 * 进程重启后缓存丢失，回退为把 DB 历史并入 prompt。
 */
function buildPrompt(question: string, history: ChatTurn[]): string {
  if (history.length === 0) return question;
  const recap = history
    .map((m) => `${m.role === 'user' ? '用户' : '助手'}：${m.content}`)
    .join('\n');
  return `【本会话历史】\n${recap}\n\n【当前问题】\n${question}`;
}

/**
 * 以 pi Agent 引擎跑一轮知识库问答：
 * 自定义工具（检索/列表/读文档）+ 白名单工具集 + forceSystemPrompt 人设替换。
 * 事件流经 onTextDelta 实时回传；引用由工具执行时收集并全局编号。
 */
export async function runPiAgent(params: RunPiAgentParams): Promise<RunPiAgentResult> {
  const env = getEnv();
  // 跨多次检索累积引用：按 chunkId 去重，编号全局递增
  const collector = new SourceRefCollector();

  const { runtime, model } = await resolveKbModel();

  const cacheKey = piSessionCacheKey(
    params.userId,
    params.knowledgeBaseId,
    params.conversationId,
  );
  const { manager, fresh } = acquireSessionManager(cacheKey);

  const resourceLoader = new DefaultResourceLoader({
    cwd: process.cwd(),
    agentDir: getAgentDir(),
    extensionFactories: [createKbSystemPromptExtension()],
  });
  await resourceLoader.reload();

  const { tools } = createKbTools({
    userId: params.userId,
    knowledgeBaseId: params.knowledgeBaseId,
    topK: params.topK ?? Number(env.RAG_TOP_K ?? 4),
    pushSources: (chunks) => collector.push(chunks),
  });

  const { session } = await createAgentSession({
    model,
    modelRuntime: runtime,
    resourceLoader,
    sessionManager: manager,
    customTools: tools,
    // 白名单：只启用知识库工具（pi 无权限沙箱，绝不暴露 bash/write）
    tools: tools.map((t) => t.name),
  });

  const onAbort = () => {
    void session.abort();
  };
  params.signal?.addEventListener('abort', onAbort, { once: true });
  const unsubscribe = session.subscribe((event) => {
    if (event.type === 'message_update' && event.assistantMessageEvent.type === 'text_delta') {
      params.onTextDelta(event.assistantMessageEvent.delta);
    }
  });

  try {
    await session.prompt(buildPrompt(params.question, fresh ? params.history : []));
    return {
      text: session.getLastAssistantText() ?? '',
      sources: [...collector.all] as SourceRef[],
    };
  } finally {
    unsubscribe();
    params.signal?.removeEventListener('abort', onAbort);
    session.dispose();
  }
}
