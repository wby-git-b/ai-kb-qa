'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('demo@ai.com');
  const [password, setPassword] = useState('12345678');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    setBusy(false);
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      setError(data.error ?? '登录失败');
      return;
    }
    router.push('/kb');
    router.refresh();
  }

  return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <form className="card" onSubmit={submit}>
        <h2>登录</h2>
        <label htmlFor="email">邮箱</label>
        <input id="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        <label htmlFor="password">密码</label>
        <input id="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <button disabled={busy}>{busy ? '登录中…' : '登录'}</button>
        {error && <div className="status err">{error}</div>}
        <div className="hint">
          没有账号？<Link href="/register">注册</Link>
        </div>
      </form>
    </div>
  );
}
