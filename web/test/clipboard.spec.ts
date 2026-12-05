import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyToClipboard } from '@/lib/clipboard';

function setupDom(execResult: boolean | Error = true) {
  const textarea = {
    style: {} as Record<string, string>,
    value: '',
    select: vi.fn(),
    setSelectionRange: vi.fn(),
    setAttribute: vi.fn(),
  };
  const appendChild = vi.fn();
  const removeChild = vi.fn();
  const execCommand = vi.fn(() => {
    if (execResult instanceof Error) throw execResult;
    return execResult;
  });
  const doc = {
    body: { appendChild, removeChild },
    createElement: vi.fn(() => textarea),
    getSelection: () => null,
    activeElement: null,
    execCommand,
  };
  vi.stubGlobal('document', doc);
  return { textarea, appendChild, removeChild, execCommand };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('copyToClipboard', () => {
  it('Clipboard API 可用时直接写入，不碰 DOM', async () => {
    const { execCommand, appendChild } = setupDom();
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyToClipboard('你好')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('你好');
    expect(appendChild).not.toHaveBeenCalled();
    expect(execCommand).not.toHaveBeenCalled();
  });

  it('Clipboard API 被拒绝时退回 execCommand 并写入全文', async () => {
    const { textarea, execCommand, removeChild } = setupDom(true);
    const writeText = vi.fn().mockRejectedValue(new Error('NotAllowedError'));
    vi.stubGlobal('navigator', { clipboard: { writeText } });

    await expect(copyToClipboard('降级文本')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalled();
    expect(execCommand).toHaveBeenCalledWith('copy');
    expect(textarea.value).toBe('降级文本');
    expect(textarea.setSelectionRange).toHaveBeenCalledWith(0, '降级文本'.length);
    // 临时节点必须清理，避免污染页面
    expect(removeChild).toHaveBeenCalledWith(textarea);
  });

  it('非安全上下文没有 navigator.clipboard 时也能复制', async () => {
    const { execCommand } = setupDom(true);
    vi.stubGlobal('navigator', {});

    await expect(copyToClipboard('http 页面')).resolves.toBe(true);
    expect(execCommand).toHaveBeenCalledWith('copy');
  });

  it('execCommand 抛错时返回 false 并清理节点', async () => {
    const { textarea, removeChild } = setupDom(new Error('不支持'));
    vi.stubGlobal('navigator', {});

    await expect(copyToClipboard('x')).resolves.toBe(false);
    expect(removeChild).toHaveBeenCalledWith(textarea);
  });

  it('execCommand 返回 false 时返回 false', async () => {
    setupDom(false);
    vi.stubGlobal('navigator', {});

    await expect(copyToClipboard('x')).resolves.toBe(false);
  });
});
