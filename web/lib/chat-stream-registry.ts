/**
 * 流式回答的重放登记表：让断线的客户端能 GET /api/chat/:id/stream 重连续传。
 *
 * 原理：POST /api/chat 的响应字节流边发边按 chunk 记录在内存；
 * 重连端点把已记录的字节从头重放（AI SDK resumeStreamIsReplay 语义下客户端会重建状态），
 * 未结束的部分继续跟随直播直到流完成。
 *
 * 边界：进程内存实现，仅适用于单实例部署（standalone/单容器）；
 * 多实例需换共享存储（Redis/DB）或粘性路由。流结束后 entry 短暂保留再回收。
 */

interface StreamEntry {
  chunks: Uint8Array[];
  done: boolean;
  waiters: Set<() => void>;
}

const entries = new Map<string, StreamEntry>();

/** 流结束后的保留窗口：覆盖"断线后立刻重连"的场景，之后 GC */
const RETAIN_MS = 5 * 60 * 1000;

function notify(entry: StreamEntry): void {
  for (const w of [...entry.waiters]) w();
}

function waitNext(entry: StreamEntry): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => {
      entry.waiters.delete(wake);
      resolve();
    };
    entry.waiters.add(wake);
  });
}

/**
 * 登记一条聊天流：tee 字节流，一边照常回给客户端，一边后台泵入登记表。
 * 同一 chatId 的旧 entry 会被替换（后发起的生成取代旧的可续传状态）。
 */
export function trackChatStream(chatId: string, res: Response): Response {
  const entry: StreamEntry = { chunks: [], done: false, waiters: new Set() };
  entries.set(chatId, entry);

  const finish = () => {
    entry.done = true;
    notify(entry);
    const timer = setTimeout(() => {
      if (entries.get(chatId) === entry) entries.delete(chatId);
    }, RETAIN_MS);
    // Node 下不让保留定时器拖住进程退出
    (timer as { unref?: () => void }).unref?.();
  };

  if (!res.body) {
    finish();
    return res;
  }

  // tee 解耦记录与客户端消费：客户端慢/停不影响登记进度
  const [clientBranch, recordBranch] = res.body.tee();
  void (async () => {
    const reader = recordBranch.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          entry.chunks.push(value);
          notify(entry);
        }
      }
    } finally {
      finish();
    }
  })();

  return new Response(clientBranch, { status: res.status, headers: res.headers });
}

/**
 * 挂接到正在进行（或刚结束仍保留）的聊天流：
 * 先重放已产生的全部字节，再跟随直播到结束。
 * 无登记（从未开始 / 已回收）返回 null。
 */
export function attachChatStream(chatId: string): ReadableStream<Uint8Array> | null {
  const entry = entries.get(chatId);
  if (!entry) return null;

  let sent = 0;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      while (sent < entry.chunks.length) {
        controller.enqueue(entry.chunks[sent++]);
      }
      if (entry.done) {
        controller.close();
        return;
      }
      await waitNext(entry);
    },
    cancel() {
      // 客户端放弃重连：不再等待
      notify(entry);
    },
  });
}
