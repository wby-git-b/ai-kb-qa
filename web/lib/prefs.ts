/** 问答偏好：存 localStorage（per-browser），聊天页发送请求时带上 */
export interface ChatPrefs {
  mode: 'auto' | 'rag' | 'agentic' | 'pi';
  topK: number;
}

const DEFAULT_PREFS: ChatPrefs = { mode: 'auto', topK: 5 };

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
