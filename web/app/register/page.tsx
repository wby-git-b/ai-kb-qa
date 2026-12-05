'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { passwordStrength } from '@/lib/password';

export default function RegisterPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? '注册失败');
        return;
      }
      router.push('/kb');
      router.refresh();
    } catch {
      // 网络异常：fetch reject 必须收口，否则按钮永久停在提交中
      setError('网络异常，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  const strength = passwordStrength(password);

  return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <form className="card" onSubmit={submit}>
        <h2>注册</h2>
        <label htmlFor="email">邮箱</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="password">密码（至少 8 位）</label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {strength && (
          <div className="hint" style={{ color: strength.color }} aria-live="polite">
            {strength.label}
          </div>
        )}
        <label htmlFor="name">昵称（可选）</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} />
        <button disabled={busy}>{busy ? '提交中…' : '注册并登录'}</button>
        {error && <div className="status err">{error}</div>}
        <div className="hint">
          已有账号？<Link href="/login">登录</Link>
        </div>
      </form>
    </div>
  );
}
