'use client';

/**
 * 复制文本到剪贴板：优先异步 Clipboard API，失败则退回 execCommand。
 * 内嵌 iframe（如 VS Code 内置预览）或 HTTP 非安全上下文下
 * navigator.clipboard.writeText 会因权限/API 缺失直接拒绝，必须兜底。
 */
export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // 权限被拒 → 走隐藏 textarea + execCommand('copy')
    }
  }
  return execCommandCopy(text);
}

function execCommandCopy(text: string): boolean {
  if (typeof document === 'undefined' || !document.body) return false;

  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  // 固定定位 + 透明，避免复制时页面滚动或闪烁
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '0';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);

  const active = document.activeElement as HTMLElement | null;
  const selection = document.getSelection();
  const saved = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  let ok = false;
  try {
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  } finally {
    document.body.removeChild(textarea);
    // 还原用户原有选区与焦点
    if (saved && selection) {
      selection.removeAllRanges();
      selection.addRange(saved);
    }
    active?.focus?.();
  }
  return ok;
}
