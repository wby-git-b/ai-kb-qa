/**
 * 问答偏好：权威存服务端（User.prefs，跨设备生效），
 * localStorage 只作离线缓存/未登录兜底，聊天页发送请求时带上。
 */
export interface ChatPrefs {
  mode: 'auto' | 'rag' | 'agentic' | 'pi';
  topK: number;
}

export const DEFAULT_PREFS: ChatPrefs = { mode: 'auto', topK: 5 };

/** 任意来源（服务端 Json / localStorage）收敛成合法偏好 */
export function normalizePrefs(raw: unknown): ChatPrefs {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_PREFS;
  const p = raw as Partial<ChatPrefs>;
  const modes: ChatPrefs['mode'][] = ['auto', 'rag', 'agentic', 'pi'];
  return {
    mode: modes.includes(p.mode as ChatPrefs['mode']) ? (p.mode as ChatPrefs['mode']) : DEFAULT_PREFS.mode,
    topK:
      typeof p.topK === 'number' && Number.isInteger(p.topK) && p.topK >= 1 && p.topK <= 20
        ? p.topK
        : DEFAULT_PREFS.topK,
  };
}

export function loadChatPrefs(): ChatPrefs {
  if (typeof window === 'undefined') return DEFAULT_PREFS;
  try {
    const raw = localStorage.getItem('chatPrefs');
    if (!raw) return DEFAULT_PREFS;
    const parsed = JSON.parse(raw) as Partial<ChatPrefs>;
    return {
      mode: parsed.mode ?? DEFAULT_PREFS.mode,
      topK: parsed.topK ?? DEFAULT_PREFS.topK,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function saveChatPrefs(prefs: ChatPrefs): void {
  localStorage.setItem('chatPrefs', JSON.stringify(prefs));
}
