'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, isUnauthorized } from '@/lib/client';
import { passwordStrength } from '@/lib/password';
import { loadChatPrefs, saveChatPrefs, type ChatPrefs } from '@/lib/prefs';
import ApiKeysCard from '@/components/api-keys-card';
import { useToast } from '@/components/toast';

interface Me {
  id: string;
  email: string;
  name: string | null;
  prefs?: ChatPrefs;
}

const DEFAULT_PREFS: ChatPrefs = { mode: 'auto', topK: 5 };

export default function SettingsPage() {
  const router = useRouter();
  const toast = useToast();
  const [me, setMe] = useState<Me | null>(null);
  const [name, setName] = useState('');
  const [prefs, setPrefs] = useState<ChatPrefs>(DEFAULT_PREFS);
  const [pwd, setPwd] = useState({ current: '', next: '', confirm: '' });
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);

  useEffect(() => {
    api<Me>('/auth/me')
      .then((user) => {
        setMe(user);
        setName(user.name ?? '');
        // 偏好权威在服务端；未落库的老账号回落 localStorage
        setPrefs(user.prefs ?? loadChatPrefs());
      })
      .catch((err: Error) => {
        if (isUnauthorized(err)) router.push('/login');
        else toast('err', err.message);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** 偏好落库：服务端权威（跨设备），localStorage 作缓存 */
  async function updatePrefs(next: ChatPrefs) {
    setPrefs(next);
    saveChatPrefs(next);
    try {
      await api('/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefs: next }),
      });
      toast('ok', '问答偏好已保存（跨设备生效）');
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function saveProfile() {
    setSavingProfile(true);
    try {
      const updated = await api<Me>('/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name }),
      });
      setMe(updated);
      toast('ok', '昵称已更新');
      // 顶栏昵称来自服务端 layout，刷新让新昵称立刻生效
      router.refresh();
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setSavingProfile(false);
    }
  }

  async function savePassword() {
    if (pwd.next !== pwd.confirm) {
      toast('err', '两次输入的新密码不一致');
      return;
    }
    setSavingPwd(true);
    try {
      await api('/auth/me', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword: pwd.current, newPassword: pwd.next }),
      });
      setPwd({ current: '', next: '', confirm: '' });
      toast('ok', '密码已修改');
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setSavingPwd(false);
    }
  }

  const strength = passwordStrength(pwd.next);

  return (
    <div className="wrap" style={{ maxWidth: 720 }}>
      <div className="card">
        <h2>个人资料</h2>
        <label htmlFor="set-email">邮箱</label>
        <input id="set-email" value={me?.email ?? ''} disabled />
        <label htmlFor="set-name">昵称</label>
        <div className="row">
          <input
            id="set-name"
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
            placeholder="展示用昵称"
          />
          <button className="inline" onClick={() => void saveProfile()} disabled={savingProfile}>
            {savingProfile ? '保存中…' : '保存'}
          </button>
        </div>
      </div>

      <div className="card">
        <h2>问答偏好</h2>
        <label htmlFor="set-mode">问答引擎</label>
        <select
          id="set-mode"
          value={prefs.mode}
          onChange={(e) => void updatePrefs({ ...prefs, mode: e.target.value as ChatPrefs['mode'] })}
        >
          <option value="auto">自动（优先 agent 引擎）</option>
          <option value="rag">rag — 经典预检索</option>
          <option value="agentic">agentic — 模型自主检索</option>
          <option value="pi">pi — agent harness 多轮工具</option>
        </select>
        <div className="hint">
          未配置真实模型 Key 时统一走离线 Mock；pi 引擎需要服务端配置网关才会启用。
        </div>

        <label htmlFor="set-topk">检索 Top K</label>
        <div className="range-row">
          <input
            id="set-topk"
            type="range"
            min={1}
            max={20}
            value={prefs.topK}
            onChange={(e) => void updatePrefs({ ...prefs, topK: Number(e.target.value) })}
          />
          <span className="range-val">{prefs.topK}</span>
        </div>
        <div className="hint">每次提问注入的资料块数量，越大越全但更慢、更占上下文。</div>
      </div>

      <ApiKeysCard />

      <div className="card">
        <h2>修改密码</h2>
        <label htmlFor="pwd-current">当前密码</label>
        <input
          id="pwd-current"
          type="password"
          value={pwd.current}
          onChange={(e) => setPwd({ ...pwd, current: e.target.value })}
        />
        <label htmlFor="pwd-next">新密码（至少 8 位）</label>
        <input
          id="pwd-next"
          type="password"
          value={pwd.next}
          onChange={(e) => setPwd({ ...pwd, next: e.target.value })}
        />
        {strength && (
          <div className="hint" style={{ color: strength.color }} aria-live="polite">
            {strength.label}
          </div>
        )}
        <label htmlFor="pwd-confirm">确认新密码</label>
        <div className="row">
          <input
            id="pwd-confirm"
            type="password"
            value={pwd.confirm}
            onChange={(e) => setPwd({ ...pwd, confirm: e.target.value })}
          />
          <button
            className="inline"
            onClick={() => void savePassword()}
            disabled={savingPwd || !pwd.current || pwd.next.length < 8}
          >
            {savingPwd ? '提交中…' : '修改密码'}
          </button>
        </div>
      </div>
    </div>
  );
}
