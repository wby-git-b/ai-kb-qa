/**
 * 轻量进程内指标（Prometheus 文本格式暴露）：
 * 计数器 + 直方图，零外部依赖，进程重启归零。
 * 用途：/api/health/metrics 供 Prometheus 抓取或人工排查——
 * 请求量/延迟、检索耗时、入库成败、问答引擎分布。
 *
 * 设计约束：标签基数必须有界（route 用声明的 label，不用原始 path），
 * 否则内存与抓取量都会失控。
 */

const DEFAULT_MS_BUCKETS = [5, 10, 25, 50, 100, 250, 500, 1000, 2500, 5000, 10000];

type Labels = Record<string, string>;

interface CounterSeries {
  labels: Labels;
  value: number;
}

interface HistogramSeries {
  labels: Labels;
  buckets: number[];
  counts: number[]; // 与 buckets 等长，最后一档为 +Inf
  sum: number;
  count: number;
}

interface MetricMeta {
  help: string;
  type: 'counter' | 'histogram';
}

const meta = new Map<string, MetricMeta>();
const counters = new Map<string, CounterSeries[]>();
const histograms = new Map<string, HistogramSeries[]>();

function labelKey(labels: Labels): string {
  return Object.keys(labels)
    .sort()
    .map((k) => `${k}=${labels[k]}`)
    .join(',');
}

function escapeLabelValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n');
}

function renderLabels(labels: Labels): string {
  const entries = Object.entries(labels);
  if (entries.length === 0) return '';
  return `{${entries.map(([k, v]) => `${k}="${escapeLabelValue(v)}"`).join(',')}}`;
}

function registerMeta(name: string, type: 'counter' | 'histogram', help: string): void {
  const existing = meta.get(name);
  if (existing && existing.type !== type) {
    throw new Error(`指标 ${name} 已注册为 ${existing.type}，不能重复注册为 ${type}`);
  }
  if (!existing) meta.set(name, { help, type });
}

/** 计数器 +1（或 +value） */
export function incCounter(
  name: string,
  labels: Labels = {},
  value = 1,
  help = '',
): void {
  registerMeta(name, 'counter', help || name);
  const series = counters.get(name) ?? [];
  const key = labelKey(labels);
  const found = series.find((s) => labelKey(s.labels) === key);
  if (found) {
    found.value += value;
  } else {
    series.push({ labels, value });
    counters.set(name, series);
  }
}

/** 直方图观测（默认毫秒桶） */
export function observeHistogram(
  name: string,
  value: number,
  labels: Labels = {},
  buckets: number[] = DEFAULT_MS_BUCKETS,
  help = '',
): void {
  registerMeta(name, 'histogram', help || name);
  const series = histograms.get(name) ?? [];
  const key = labelKey(labels);
  let found = series.find((s) => labelKey(s.labels) === key);
  if (!found) {
    found = { labels, buckets, counts: new Array(buckets.length + 1).fill(0), sum: 0, count: 0 };
    series.push(found);
    histograms.set(name, series);
  }
  found.sum += value;
  found.count += 1;
  const idx = found.buckets.findIndex((b) => value <= b);
  found.counts[idx === -1 ? found.buckets.length : idx] += 1;
}

function renderCounters(): string[] {
  const lines: string[] = [];
  for (const [name, series] of counters) {
    lines.push(`# HELP ${name} ${meta.get(name)?.help ?? name}`);
    lines.push(`# TYPE ${name} counter`);
    for (const s of series) {
      lines.push(`${name}${renderLabels(s.labels)} ${s.value}`);
    }
  }
  return lines;
}

function renderHistograms(): string[] {
  const lines: string[] = [];
  for (const [name, series] of histograms) {
    lines.push(`# HELP ${name} ${meta.get(name)?.help ?? name}`);
    lines.push(`# TYPE ${name} histogram`);
    for (const s of series) {
      let cumulative = 0;
      for (let i = 0; i < s.buckets.length; i++) {
        cumulative += s.counts[i];
        lines.push(
          `${name}_bucket${renderLabels({ ...s.labels, le: String(s.buckets[i]) })} ${cumulative}`,
        );
      }
      cumulative += s.counts[s.buckets.length];
      lines.push(`${name}_bucket${renderLabels({ ...s.labels, le: '+Inf' })} ${cumulative}`);
      lines.push(`${name}_sum${renderLabels(s.labels)} ${s.sum}`);
      lines.push(`${name}_count${renderLabels(s.labels)} ${s.count}`);
    }
  }
  return lines;
}

/** Prometheus 文本格式输出 */
export function renderPrometheus(): string {
  return [...renderCounters(), ...renderHistograms(), ''].join('\n');
}

export interface MetricSnapshot {
  counters: Array<{ name: string; help: string; series: Array<{ labels: Labels; value: number }> }>;
  histograms: Array<{
    name: string;
    help: string;
    series: Array<{ labels: Labels; count: number; sum: number; avg: number; p50: number; p95: number }>;
  }>;
}

/** JSON 快照：供 /api/stats 产品化统计页消费（Prometheus 文本格式不适合前端直读） */
export function metricsSnapshot(): MetricSnapshot {
  const counterList: MetricSnapshot['counters'] = [];
  for (const [name, series] of counters) {
    counterList.push({
      name,
      help: meta.get(name)?.help ?? name,
      series: series.map((s) => ({ labels: s.labels, value: s.value })),
    });
  }

  const histogramList: MetricSnapshot['histograms'] = [];
  for (const [name, series] of histograms) {
    histogramList.push({
      name,
      help: meta.get(name)?.help ?? name,
      series: series.map((s) => {
        const p = (q: number) => {
          const target = s.count * q;
          let cumulative = 0;
          for (let i = 0; i < s.counts.length; i++) {
            cumulative += s.counts[i];
            if (cumulative >= target) {
              return i < s.buckets.length ? s.buckets[i] : s.sum / Math.max(s.count, 1);
            }
          }
          return s.sum / Math.max(s.count, 1);
        };
        return {
          labels: s.labels,
          count: s.count,
          sum: s.sum,
          avg: s.count ? s.sum / s.count : 0,
          p50: p(0.5),
          p95: p(0.95),
        };
      }),
    });
  }

  return { counters: counterList, histograms: histogramList };
}

/** 仅供测试重置 */
export function resetMetrics(): void {
  meta.clear();
  counters.clear();
  histograms.clear();
}

/** 默认毫秒桶（导出供测试断言） */
export const MS_BUCKETS = DEFAULT_MS_BUCKETS;
