'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api, isUnauthorized } from '@/lib/client';
import Skeleton from '@/components/skeleton';

interface StatsResponse {
  data: {
    knowledgeBases: { owned: number; shared: number };
    documents: {
      byStatus: Array<{ status: string; count: number }>;
      total: number;
      recent7d: number;
    };
    chunks: { total: number };
    conversations: { total: number; messages: number };
    topKbs: Array<{ id: string; name: string; updatedAt: string; _count: { documents: number } }>;
  };
  runtime: {
    counters: Array<{ name: string; help: string; series: Array<{ labels: Record<string, string>; value: number }> }>;
    histograms: Array<{
      name: string;
      help: string;
      series: Array<{ labels: Record<string, string>; count: number; avg: number; p50: number; p95: number }>;
    }>;
  };
}

function counterSeries(
  stats: StatsResponse | null,
  name: string,
): Array<{ labels: Record<string, string>; value: number }> {
  return stats?.runtime.counters.find((c) => c.name === name)?.series ?? [];
}

function BarRow({ label, value, max, display }: { label: string; value: number; max: number; display?: string }) {
  const pct = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="bar-row">
      <div className="bar-label" title={label}>{label}</div>
      <div className="bar-track"><div className="bar-fill" style={{ width: `${pct}%` }} /></div>
      <div className="bar-val">{display ?? value}</div>
    </div>
  );
}

/** 用量统计：DB 聚合（持久） + 运行指标（自上次重启） */
export default function StatsPage() {
  const router = useRouter();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api<StatsResponse>('/stats')
      .then(setStats)
      .catch((err: Error) => {
        if (isUnauthorized(err)) router.push('/login');
        else setError(err.message);
      });
  }, [router]);

  if (error) {
    return <div className="wrap"><div className="status err">加载失败：{error}</div></div>;
  }
  if (!stats) {
    return (
      <div className="wrap">
        <div className="card"><h2>加载统计中…</h2><Skeleton lines={4} /></div>
      </div>
    );
  }

  const { data, runtime } = stats;
  const engineSeries = counterSeries(stats, 'chat_streams_total');
  const retrievalSeries = counterSeries(stats, 'retrieval_queries_total');
  const retrievalHit = retrievalSeries.find((s) => s.labels.hit === 'true')?.value ?? 0;
  const retrievalMiss = retrievalSeries.find((s) => s.labels.hit === 'false')?.value ?? 0;
  const retrievalTotal = retrievalHit + retrievalMiss;
  const hitRate = retrievalTotal ? Math.round((retrievalHit / retrievalTotal) * 100) : 0;
  const chatHist = runtime.histograms.find((h) => h.name === 'retrieval_duration_ms')?.series[0];
  const maxDocCount = Math.max(1, ...data.topKbs.map((k) => k._count.documents));

  return (
    <div className="wrap">
      <div className="card">
        <h2>数据概览</h2>
        <div className="stat-grid">
          <div className="stat-tile"><div className="num">{data.knowledgeBases.owned + data.knowledgeBases.shared}</div><div className="lbl">知识库（自有 {data.knowledgeBases.owned} · 共享 {data.knowledgeBases.shared}）</div></div>
          <div className="stat-tile"><div className="num">{data.documents.total}</div><div className="lbl">文档（近 7 日 +{data.documents.recent7d}）</div></div>
          <div className="stat-tile"><div className="num">{data.chunks.total}</div><div className="lbl">向量分块</div></div>
          <div className="stat-tile"><div className="num">{data.conversations.total}</div><div className="lbl">会话</div></div>
          <div className="stat-tile"><div className="num">{data.conversations.messages}</div><div className="lbl">消息</div></div>
          <div className="stat-tile"><div className="num">{hitRate}%</div><div className="lbl">检索命中率（运行期）</div></div>
        </div>
      </div>

      <div className="card">
        <h2>文档状态</h2>
        {data.documents.byStatus.length === 0 && <div className="hint">还没有文档，去知识库上传吧。</div>}
        {data.documents.byStatus.map((s) => (
          <BarRow
            key={s.status}
            label={s.status === 'READY' ? '已就绪' : s.status === 'FAILED' ? '失败' : s.status}
            value={s.count}
            max={data.documents.total || 1}
          />
        ))}
      </div>

      <div className="card">
        <h2>活跃知识库（按最近更新）</h2>
        {data.topKbs.length === 0 && <div className="hint">还没有知识库。</div>}
        {data.topKbs.map((kb) => (
          <BarRow
            key={kb.id}
            label={kb.name}
            value={kb._count.documents}
            max={maxDocCount}
            display={`${kb._count.documents} 篇`}
          />
        ))}
        <div className="hint"><Link href="/kb">管理知识库 →</Link></div>
      </div>

      <div className="card">
        <h2>运行指标（自上次重启）</h2>
        {engineSeries.length === 0 && retrievalSeries.length === 0 && (
          <div className="hint">还没有运行数据——提几个问题后再来。</div>
        )}
        {engineSeries.length > 0 && (
          <>
            <label>问答次数（按引擎）</label>
            {engineSeries.map((s) => (
              <BarRow
                key={s.labels.engine}
                label={s.labels.engine}
                value={s.value}
                max={Math.max(...engineSeries.map((x) => x.value))}
              />
            ))}
          </>
        )}
        {retrievalTotal > 0 && (
          <>
            <label>检索命中 / 未命中</label>
            <BarRow label="命中" value={retrievalHit} max={retrievalTotal} />
            <BarRow label="未命中" value={retrievalMiss} max={retrievalTotal} />
          </>
        )}
        {chatHist && (
          <>
            <label>检索耗时</label>
            <div className="hint" style={{ marginTop: 0 }}>
              平均 {Math.round(chatHist.avg)} ms · p50 {Math.round(chatHist.p50)} ms · p95 {Math.round(chatHist.p95)} ms（{chatHist.count} 次）
            </div>
          </>
        )}
        <div className="hint">
          指标同时以 Prometheus 文本暴露于 <code>/api/health/metrics</code>，进程重启归零。
        </div>
      </div>
    </div>
  );
}
