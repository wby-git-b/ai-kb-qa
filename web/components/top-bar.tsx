'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

export default function TopBar({ email }: { email?: string | null }) {
  const pathname = usePathname();
  const router = useRouter();
  const active = (prefix: string) => (pathname.startsWith(prefix) ? 'active' : '');

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
    router.refresh();
  }

  return (
    <header className="topbar">
      <h1>📚 AI 知识库问答</h1>
      <Link className={active('/kb')} href="/kb">知识库</Link>
      <Link className={active('/chat')} href="/chat">对话</Link>
      <div className="right">
        {email ? (
          <>
            <span>{email}</span>
            <button className="inline secondary" onClick={logout}>退出</button>
          </>
        ) : (
          <Link href="/login">登录</Link>
        )}
      </div>
    </header>
  );
}
