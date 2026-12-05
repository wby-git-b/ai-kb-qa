import { describe, expect, it } from 'vitest';
import { attachChatStream, trackChatStream } from '../lib/chat-stream-registry';

function streamFrom(chunks: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    pull(controller) {
      if (i >= chunks.length) {
        controller.close();
        return;
      }
      controller.enqueue(encoder.encode(chunks[i++]));
    },
  });
}

async function readAll(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let out = '';
  const reader = stream.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return out;
    out += decoder.decode(value, { stream: true });
  }
}

describe('chat-stream-registry', () => {
  it('重放已产生字节并跟随直播到结束', async () => {
    const source = new TextEncoder();
    // 用可控的源流：先发一段，attach 后再发一段并结束
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const src = new ReadableStream<Uint8Array>({ start: (c) => (controller = c) });
    const tracked = trackChatStream('c1', new Response(src));
    controller.enqueue(source.encode('data: 一\n\n'));
    await new Promise((r) => setTimeout(r, 10));

    const attached = attachChatStream('c1');
    expect(attached).not.toBeNull();
    const resultPromise = readAll(attached!);

    await new Promise((r) => setTimeout(r, 10));
    controller.enqueue(source.encode('data: 二\n\n'));
    controller.close();

    expect(await resultPromise).toBe('data: 一\n\ndata: 二\n\n');
  });

  it('未登记（无进行中回答）返回 null', () => {
    expect(attachChatStream('missing')).toBeNull();
  });

  it('后发起的生成取代旧登记', async () => {
    trackChatStream('c2', new Response(streamFrom(['旧'])));
    await new Promise((r) => setTimeout(r, 10));
    trackChatStream('c2', new Response(streamFrom(['新'])));
    await new Promise((r) => setTimeout(r, 10));
    const attached = attachChatStream('c2');
    expect(attached).not.toBeNull();
    expect(await readAll(attached!)).toBe('新');
  });
});
