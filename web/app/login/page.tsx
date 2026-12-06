'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { fieldErrorsOf } from '@/lib/field-errors';

// 与 lib/validation 的 loginSchema 同规则——只做即时反馈，服务端校验才是事实源
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function LoginPage() {
  const router = useRouter();
  const search = useSearchParams();
  // 落地页「试用演示账号」入口：?demo=1 预填，账号不存在时用户仍可改成自己的
  const isDemo = search.get('demo') === '1';
  // 邀请落地页跳转带 ?email=<受邀邮箱>：预填，减少登录错号
  const [email, setEmail] = useState(search.get('email') ?? (isDemo ? 'demo@ai.com' : ''));
  const [password, setPassword] = useState(isDemo ? '12345678' : '');
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  // 路由守卫带来的 ?next= 回跳；只接受站内相对路径，防开放重定向
  const nextParam = search.get('next');
  const target = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/kb';

  function clearField(field: string) {
    setFieldErr((m) => (m[field] ? { ...m, [field]: '' } : m));
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      // 本地先校验：打错邮箱不必等一个网络来回才知道
      const local: Record<string, string> = {};
      if (!EMAIL_RE.test(email.trim())) local.email = '邮箱格式不正确';
      if (!password) local.password = '密码必填';
      if (Object.keys(local).length > 0) {
        setFieldErr(local);
        return;
      }
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // 字段级错误就地展示；没有字段信息才退回整表单报错（如"该邮箱未注册"）
        const map = fieldErrorsOf(data.details);
        setFieldErr(map);
        setError(Object.keys(map).length > 0 ? '' : (data.error ?? '登录失败'));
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
      {/* noValidate：报错文案统一由下方字段提示给，不依赖原生气泡 */}
      <form className="card" onSubmit={submit} noValidate>
        <h2>登录</h2>
        <label htmlFor="email">邮箱</label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          placeholder="you@example.com"
          value={email}
          onChange={(e) => {
            setEmail(e.target.value);
            clearField('email');
          }}
          aria-invalid={fieldErr.email ? true : undefined}
          aria-describedby={fieldErr.email ? 'email-err' : undefined}
        />
        {fieldErr.email && (
          <div className="field-err" id="email-err" role="alert">
            {fieldErr.email}
          </div>
        )}
        <label htmlFor="password">密码</label>
        <input
          id="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => {
            setPassword(e.target.value);
            clearField('password');
          }}
          aria-invalid={fieldErr.password ? true : undefined}
          aria-describedby={fieldErr.password ? 'password-err' : undefined}
        />
        {fieldErr.password && (
          <div className="field-err" id="password-err" role="alert">
            {fieldErr.password}
          </div>
        )}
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
