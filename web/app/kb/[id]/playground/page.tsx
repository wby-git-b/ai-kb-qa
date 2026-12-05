'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, isUnauthorized } from '@/lib/client';
import { buildCitationHref } from '@/lib/citation';
import { formatDate } from '@/lib/format';
import type { RetrievedChunk } from '@ai-kb/core';

interface RetrieveResult {
  chunks: RetrievedChunk[];
  tookMs: number;
}

const DEFAULT_PARAMS = { topK: 5, minScore: 0, filename: '', dateFrom: '', dateTo: '' };

/** 检索测试台：不经过 LLM，直接看候选分块与相似度，调试阈值/过滤条件 */
export default function PlaygroundPage() {
  const { id: kbId } = useParams<{ id: string }>();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [params, setParams] = useState(DEFAULT_PARAMS);
  const [result, setResult] = useState<RetrieveResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run() {
    if (!query.trim() || busy) return;
    setBusy(true);
    setError('');
    try {
      const data = await api<RetrieveResult>(`/kb/${kbId}/retrieve`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: query.trim(),
          topK: params.topK,
          minScore: params.minScore,
          filename: params.filename.trim() || undefined,
          dateFrom: params.dateFrom || undefined,
          dateTo: params.dateTo || undefined,
        }),
      });
      setResult(data);
    } catch (err) {
      const message = (err as Error).message;
      if (isUnauthorized(err)) router.push('/login');
      else setError(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <div className="row" style={{ marginBottom: 12 }}>
        <Link href={`/kb/${kbId}`}>← 返回知识库</Link>
        <strong style={{ marginLeft: 8 }}>检索测试台</strong>
      </div>

      <div className="playground-layout">
        <div className="card">
          <h2>检索参数</h2>
          <label htmlFor="pg-topk">Top K（返回候选数）</label>
          <div className="range-row">
            <input
              id="pg-topk"
              type="range"
              min={1}
              max={20}
              value={params.topK}
              onChange={(e) => setParams({ ...params, topK: Number(e.target.value) })}
            />
            <span className="range-val">{params.topK}</span>
          </div>

          <label htmlFor="pg-score">分数阈值（低于此分丢弃）</label>
          <div className="range-row">
            <input
              id="pg-score"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={params.minScore}
              onChange={(e) => setParams({ ...params, minScore: Number(e.target.value) })}
            />
            <span className="range-val">{params.minScore.toFixed(2)}</span>
          </div>

          <label htmlFor="pg-filename">文件名过滤</label>
          <input
            id="pg-filename"
            placeholder="模糊匹配，如：报销"
            value={params.filename}
            onChange={(e) => setParams({ ...params, filename: e.target.value })}
          />

          <label htmlFor="pg-from">日期范围（含边界，YYYY-MM-DD）</label>
          <div className="row">
            <input
              id="pg-from"
              placeholder="起始，如 2026-01-01"
              value={params.dateFrom}
              onChange={(e) => setParams({ ...params, dateFrom: e.target.value })}
            />
            <input
              placeholder="截止，如 2026-12-31"
              value={params.dateTo}
              onChange={(e) => setParams({ ...params, dateTo: e.target.value })}
            />
          </div>

          <div className="hint">
            阈值调 0 可看到全部候选分数，用于校准 RAG_MIN_SCORE。
          </div>
        </div>

        <div>
          <div className="card">
            <h2>测试查询</h2>
            <div className="row">
              <input
                placeholder="输入问题，看会召回哪些片段"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) =>
                  e.key === 'Enter' && !e.nativeEvent.isComposing && void run()
                }
              />
              <button className="inline" onClick={() => void run()} disabled={busy || !query.trim()}>
                {busy ? '检索中…' : '运行'}
              </button>
            </div>
            {error && <div className="status err">{error}</div>}
          </div>

          {result && (
            <div className="card">
              <h2>
                命中结果（{result.chunks.length}）
                <span className="muted" style={{ marginLeft: 8, fontWeight: 400 }}>
                  耗时 {result.tookMs} ms
                </span>
              </h2>
              {result.chunks.length === 0 && (
                <div className="hint">没有命中任何分块——试试降低阈值，或往知识库上传文档。</div>
              )}
              {result.chunks.map((c) => (
                <div key={c.chunkId} className="chunk-card">
                  <div className="chunk-head">
                    <span className="score-badge">score {c.score.toFixed(3)}</span>
                    <strong style={{ fontSize: 13 }}>《{c.filename}》</strong>
                    <span className="muted" style={{ fontSize: 12 }}>
                      #{c.chunkIndex}
                      {c.docCreatedAt ? ` · ${formatDate(c.docCreatedAt)}` : ''}
                    </span>
                    <span className="spacer" />
                    <Link
                      className="cite"
                      href={buildCitationHref(kbId, {
                        documentId: c.documentId,
                        chunkId: c.chunkId,
                      })}
                      target="_blank"
                      title="跳转原文并高亮"
                    >
                      原文
                    </Link>
                  </div>
                  <div className="chunk-body">{c.content}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
