import { beforeEach, describe, expect, it } from 'vitest';
import {
  incCounter,
  observeHistogram,
  renderPrometheus,
  resetMetrics,
} from '@/lib/metrics';

beforeEach(() => {
  resetMetrics();
});

describe('指标注册与渲染', () => {
  it('计数器按标签序列累加', () => {
    incCounter('http_requests_total', { route: 'GET /api/kb', status: '200' });
    incCounter('http_requests_total', { route: 'GET /api/kb', status: '200' }, 2);
    incCounter('http_requests_total', { route: 'GET /api/kb', status: '500' });

    const out = renderPrometheus();
    expect(out).toContain('# TYPE http_requests_total counter');
    expect(out).toContain('http_requests_total{route="GET /api/kb",status="200"} 3');
    expect(out).toContain('http_requests_total{route="GET /api/kb",status="500"} 1');
  });

  it('直方图输出累积分桶 + sum + count', () => {
    observeHistogram('latency_ms', 3, { route: 'x' }, [5, 10], '测试耗时');
    observeHistogram('latency_ms', 7, { route: 'x' }, [5, 10], '测试耗时');
    observeHistogram('latency_ms', 999, { route: 'x' }, [5, 10], '测试耗时');

    const out = renderPrometheus();
    expect(out).toContain('# TYPE latency_ms histogram');
    expect(out).toContain('latency_ms_bucket{route="x",le="5"} 1');
    expect(out).toContain('latency_ms_bucket{route="x",le="10"} 2');
    expect(out).toContain('latency_ms_bucket{route="x",le="+Inf"} 3');
    expect(out).toContain('latency_ms_sum{route="x"} 1009');
    expect(out).toContain('latency_ms_count{route="x"} 3');
  });

  it('标签值转义引号与反斜杠', () => {
    incCounter('weird_total', { label: 'a"b\\c' });
    expect(renderPrometheus()).toContain('weird_total{label="a\\"b\\\\c"} 1');
  });

  it('同名不同类型注册被拒绝', () => {
    incCounter('dup_total');
    expect(() => observeHistogram('dup_total', 1)).toThrow(/已注册/);
  });

  it('resetMetrics 清空全部序列', () => {
    incCounter('tmp_total');
    resetMetrics();
    expect(renderPrometheus()).not.toContain('tmp_total');
  });
});
