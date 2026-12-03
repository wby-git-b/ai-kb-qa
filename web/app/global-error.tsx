'use client';

/** 根级错误边界：layout 自身崩溃时兜底（会替换整个页面，需自带 html/body） */
export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <html lang="zh-CN">
      <body style={{ font: '15px/1.6 system-ui, sans-serif', padding: 40, textAlign: 'center' }}>
        <h2>应用出错了</h2>
        <p style={{ color: '#65676b' }}>{error.message || '发生了未知错误'}</p>
        <button
          onClick={reset}
          style={{
            marginTop: 16, padding: '8px 16px', cursor: 'pointer',
            background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8,
          }}
        >
          重试
        </button>
      </body>
    </html>
  );
}
