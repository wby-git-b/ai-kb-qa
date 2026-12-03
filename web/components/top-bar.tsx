'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

type Theme = 'system' | 'light' | 'dark';

function applyTheme(theme: Theme) {
  const root = document.documentElement;
  if (theme === 'system') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export default function TopBar({ email, name }: { email?: string | null; name?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const [theme, setTheme] = useState<Theme>('system');
  const active = (prefix: string) => (pathname.startsWith(prefix) ? 'active' : '');

  useEffect(() => {
    const saved = (localStorage.getItem('theme') as Theme | null) ?? 'system';
    setTheme(saved);
    applyTheme(saved);
  }, []);

  function cycleTheme() {
    const next: Theme = theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
    setTheme(next);
    localStorage.setItem('theme', next);
    applyTheme(next);
  }

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <header className="topbar">
      <h1><Link href="/" style={{ color: 'inherit' }}>AI 知识库问答</Link></h1>
      {/* 未登录不展示产品导航：受保护页会被路由守卫弹回，点了也是空跳 */}
      {email && (
        <>
          <Link className={active('/kb')} href="/kb">知识库</Link>
          <Link className={active('/chat')} href="/chat">对话</Link>
          <Link className={active('/stats')} href="/stats">统计</Link>
          <Link className={active('/settings')} href="/settings">设置</Link>
        </>
      )}
      <div className="right">
        <button
          className="inline secondary"
          onClick={cycleTheme}
          title="切换主题（跟随系统 / 浅色 / 深色）"
          aria-label="切换主题"
        >
          {theme === 'system' ? '◐' : theme === 'light' ? '☀' : '☾'}
        </button>
        {email ? (
          <>
            {/* 优先展示昵称，邮箱放 tooltip（E2E 断言邮箱可见：无昵称的账号回退邮箱） */}
            <span className="user-email" title={email}>{name || email}</span>
            <button className="inline secondary" onClick={logout}>退出</button>
          </>
        ) : (
          <>
            <Link href="/login">登录</Link>
            <Link href="/register">注册</Link>
          </>
        )}
      </div>
    </header>
  );
}
