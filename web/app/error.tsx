'use client';

/** 路由级错误边界：渲染崩溃时给出恢复入口，而不是白屏 */
export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="wrap">
      <div className="card" style={{ textAlign: 'center', padding: 40 }}>
        <h2 style={{ color: 'var(--text)', fontSize: 18 }}>页面出错了</h2>
        <p className="muted">{error.message || '发生了未知错误'}</p>
        <div className="toolbar" style={{ justifyContent: 'center' }}>
          <button onClick={reset}>重试</button>
          <a className="btn secondary" href="/kb">回到知识库</a>
        </div>
      </div>
    </div>
  );
}
