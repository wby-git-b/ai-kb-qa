'use client';

import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { copyToClipboard } from '@/lib/clipboard';
import { formatTime } from '@/lib/format';
import { useConfirm } from '@/components/confirm';
import { useToast } from '@/components/toast';

interface KeyRow {
  id: string;
  name: string;
  prefix: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** API Key 管理卡：创建（明文仅一次）/ 列表（prefix + 最近使用）/ 撤销 */
export default function ApiKeysCard() {
  const confirm = useConfirm();
  const toast = useToast();
  const [keys, setKeys] = useState<KeyRow[] | null>(null);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  /** 刚创建的明文：只展示这一次 */
  const [freshKey, setFreshKey] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api<{ keys: KeyRow[] }>('/keys');
      setKeys(data.keys);
    } catch {
      // 列表加载失败按空处理，创建仍可用
      setKeys([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function create() {
    const trimmed = name.trim();
    if (!trimmed) return;
    setCreating(true);
    setFreshKey(null);
    try {
      const res = await api<{ key: string }>('/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: trimmed }),
      });
      setName('');
      setFreshKey(res.key);
      toast('ok', 'API Key 已创建，请立即复制保存');
      await load();
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setCreating(false);
    }
  }

  async function revoke(row: KeyRow) {
    const ok = await confirm({
      title: '撤销 API Key',
      body: `撤销「${row.name}」后，使用该 Key 的调用立即失效（401）。`,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/keys/${row.id}`, { method: 'DELETE' });
      toast('ok', '已撤销');
      await load();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function copyKey() {
    if (!freshKey) return;
    const ok = await copyToClipboard(freshKey);
    toast(ok ? 'ok' : 'err', ok ? '已复制到剪贴板' : '复制失败，请手动复制');
  }

  return (
    <div className="card">
      <h2>API Key（程序化访问）</h2>
      <div className="hint">
        用于脚本 / CI 等非浏览器场景：请求头带 Authorization: Bearer ak_… ，与登录态等效（权限、限流一致）。
      </div>
      <label htmlFor="key-name">名称（便于分辨）</label>
      <div className="row">
        <input
          id="key-name"
          placeholder="如 CI 脚本"
          value={name}
          maxLength={50}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="inline" onClick={() => void create()} disabled={creating || !name.trim()}>
          {creating ? '创建中…' : '创建'}
        </button>
      </div>
      {freshKey && (
        <div className="invite-link">
          <div className="hint">明文只显示这一次，关闭前请复制保存：</div>
          <div className="row">
            <input
              readOnly
              value={freshKey}
              onFocus={(e) => e.currentTarget.select()}
              aria-label="新建的 API Key"
            />
            <button className="inline secondary" onClick={() => void copyKey()}>复制</button>
          </div>
        </div>
      )}
      {keys === null ? (
        <div className="hint">加载中…</div>
      ) : keys.length === 0 ? (
        <div className="hint">还没有 API Key。</div>
      ) : (
        keys.map((row) => (
          <div key={row.id} className="list-item">
            <div className="grow">
              <div className="title">
                {row.name} <span className="badge gray">{row.prefix}…</span>
              </div>
              <div className="meta">
                {formatTime(row.createdAt)} 创建 ·{' '}
                {row.lastUsedAt ? `最近使用 ${formatTime(row.lastUsedAt)}` : '未使用过'}
              </div>
            </div>
            <button className="inline danger" onClick={() => void revoke(row)}>撤销</button>
          </div>
        ))
      )}
    </div>
  );
}
