import { withRoute } from '@/lib/http';
import { renderPrometheus } from '@/lib/metrics';

export const dynamic = 'force-dynamic';

/**
 * Prometheus 文本格式指标（只读、无敏感数据）。
 * 抓取配置指向这里即可；排查时也可直接 curl 看请求量/延迟/检索/入库分布。
 */
export const GET = withRoute('GET /api/health/metrics', async () => {
  return new Response(renderPrometheus(), {
    headers: { 'content-type': 'text/plain; version=0.0.4; charset=utf-8' },
  });
});
