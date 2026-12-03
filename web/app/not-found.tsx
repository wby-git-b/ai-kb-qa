import Link from 'next/link';

export default function NotFound() {
  return (
    <div className="wrap">
      <div className="card" style={{ textAlign: 'center', padding: 48 }}>
        <h2 style={{ color: 'var(--text)', fontSize: 20 }}>页面不存在</h2>
        <p className="muted">链接可能已失效，或你没有访问权限。</p>
        <div className="toolbar" style={{ justifyContent: 'center' }}>
          <Link className="btn" href="/kb">回到知识库</Link>
          <Link className="btn secondary" href="/">首页</Link>
        </div>
      </div>
    </div>
  );
}
