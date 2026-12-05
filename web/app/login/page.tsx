'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';

export default function LoginPage() {
  const router = useRouter();
  const search = useSearchParams();
  // 落地页「试用演示账号」入口：?demo=1 预填，账号不存在时用户仍可改成自己的
  const isDemo = search.get('demo') === '1';
  const [email, setEmail] = useState(isDemo ? 'demo@ai.com' : '');
  const [password, setPassword] = useState(isDemo ? '12345678' : '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // 路由守卫带来的 ?next= 回跳；只接受站内相对路径，防开放重定向
  const nextParam = search.get('next');
  const target = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/kb';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error ?? '登录失败');
        return;
      }
      router.push(target);
      router.refresh();
    } catch {
      // 网络异常：fetch reject 必须收口，否则按钮永久停在"登录中…"
      setError('网络异常，请稍后重试');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <form className="card" onSubmit={submit}>
        <h2>登录</h2>
        <label htmlFor="email">邮箱</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <label htmlFor="password">密码</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <button disabled={busy}>{busy ? '登录中…' : '登录'}</button>
        {error && <div className="status err">{error}</div>}
        {isDemo && (
          <div className="hint">已预填演示账号，直接点登录即可体验（账号不存在时可改为自己的）。</div>
        )}
        <div className="hint">
          没有账号？<Link href="/register">注册</Link>
        </div>
      </form>
    </div>
  );
}
