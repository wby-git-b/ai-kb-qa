import Skeleton from '@/components/skeleton';

/** 路由级加载态：骨架屏替代整页空白 */
export default function Loading() {
  return (
    <div className="wrap">
      <div className="card">
        <Skeleton lines={2} />
      </div>
      <div className="card">
        <Skeleton lines={5} />
      </div>
    </div>
  );
}
