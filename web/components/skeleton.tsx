/** 列表骨架屏：加载态占位，避免页面闪白 */
export default function Skeleton({ lines = 3, width = '100%' }: { lines?: number; width?: string }) {
  return (
    <div aria-hidden>
      {Array.from({ length: lines }).map((_, i) => (
        <div
          key={i}
          className="skeleton"
          style={{ width: i === lines - 1 ? '60%' : width }}
        />
      ))}
    </div>
  );
}
