'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { fieldErrorsOf } from '@/lib/field-errors';
import { passwordStrength } from '@/lib/password';

// 与 lib/validation 的 registerSchema 同规则——只做即时反馈，服务端校验才是事实源
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export default function RegisterPage() {
  const router = useRouter();
  const search = useSearchParams();
  // 邀请落地页跳转带 ?next=/invite/<token>&email=<受邀邮箱>：注册完回跳、邮箱预填
  const nextParam = search.get('next');
  const target = nextParam && nextParam.startsWith('/') && !nextParam.startsWith('//') ? nextParam : '/kb';
  const [email, setEmail] = useState(search.get('email') ?? '');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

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
      if (password.length < 8) local.password = '密码至少 8 位';
      else if (password.length > 128) local.password = '密码最长 128 位';
      if (name.trim().length > 50) local.name = '昵称最长 50 字';
      if (Object.keys(local).length > 0) {
        setFieldErr(local);
        return;
      }
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, name }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        // 字段级错误就地展示；没有字段信息才退回整表单报错
        const map = fieldErrorsOf(data.details);
        setFieldErr(map);
        setError(Object.keys(map).length > 0 ? '' : (data.error ?? '注册失败'));
        return;
      }
      router.push(target);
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
      {/* noValidate：报错文案统一由下方字段提示给，不依赖原生气泡 */}
      <form className="card" onSubmit={submit} noValidate>
        <h2>注册</h2>
        <label htmlFor="email">邮箱</label>
        <input
          id="email"
          type="email"
          autoComplete="email"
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
        <label htmlFor="password">密码（至少 8 位）</label>
        <input
          id="password"
          type="password"
          autoComplete="new-password"
          minLength={8}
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
        {strength && (
          <div className="hint" style={{ color: strength.color }} aria-live="polite">
            {strength.label}
          </div>
        )}
        <label htmlFor="name">昵称（可选）</label>
        <input
          id="name"
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            clearField('name');
          }}
          aria-invalid={fieldErr.name ? true : undefined}
          aria-describedby={fieldErr.name ? 'name-err' : undefined}
        />
        {fieldErr.name && (
          <div className="field-err" id="name-err" role="alert">
            {fieldErr.name}
          </div>
        )}
        <button disabled={busy}>{busy ? '提交中…' : '注册并登录'}</button>
        {error && <div className="status err">{error}</div>}
        <div className="hint">
          已有账号？<Link href="/login">登录</Link>
        </div>
      </form>
    </div>
  );
}
