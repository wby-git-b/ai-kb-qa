'use client';

import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, apiUpload, isUnauthorized } from '@/lib/client';
import { useConfirm } from '@/components/confirm';
import Skeleton from '@/components/skeleton';
import { useToast } from '@/components/toast';

interface Chunk {
  id: string;
  chunkIndex: number;
  content: string;
  startOffset: number | null;
  endOffset: number | null;
}
interface Doc {
  id: string;
  filename: string;
  status: string;
  chunkCount: number;
  source: string;
  sourceUrl: string | null;
  errorMessage: string | null;
  content?: string | null;
  chunks?: Chunk[];
}

interface Member {
  id: string;
  /** 账号 id：识别"自己那一行"（成员记录 id 与账号 id 不同） */
  userId?: string;
  role: 'owner' | 'viewer' | 'editor';
  email: string;
  name: string | null;
}

const ROLE_LABEL: Record<string, string> = {
  owner: '所有者',
  editor: '可编辑',
  viewer: '只读',
};

const STATUS_LABEL: Record<string, string> = {
  READY: '已入库',
  PROCESSING: '入库中',
  PENDING: '待处理',
  FAILED: '失败',
};

export default function KbDetailPage() {
  const { id: kbId } = useParams<{ id: string }>();
  const router = useRouter();
  const search = useSearchParams();
  const confirm = useConfirm();
  const toast = useToast();
  const activeChunkId = search.get('chunk');

  // null = 加载中（与空数组区分：加载态不能伪装成"还没有文档"）
  const [docs, setDocs] = useState<Doc[] | null>(null);
  const [activeDoc, setActiveDoc] = useState<Doc | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState('');
  const [uploadPct, setUploadPct] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const markRef = useRef<HTMLElement>(null);
  const [role, setRole] = useState<'owner' | 'editor' | 'viewer'>('viewer');
  // 权限未加载完 / 加载失败时不能按「只读」渲染，否则会把无权访问伪装成正常空库
  const [roleLoaded, setRoleLoaded] = useState(false);
  const [accessError, setAccessError] = useState<string | null>(null);
  const [kbName, setKbName] = useState('');
  const [kbDesc, setKbDesc] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [members, setMembers] = useState<Member[] | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'viewer' | 'editor'>('viewer');
  const canWrite = role === 'owner' || role === 'editor';

  const loadMembers = useCallback(async () => {
    try {
      const data = await api<{ myUserId: string; owner: Member | null; members: Member[] }>(
        `/kb/${kbId}/members`,
      );
      setMyUserId(data.myUserId);
      setMembers([...(data.owner ? [data.owner] : []), ...data.members]);
    } catch {
      // 成员列表加载失败不阻塞文档管理
    }
  }, [kbId]);

  useEffect(() => {
    void loadMembers();
    api<{ name: string; description: string | null; role: 'owner' | 'editor' | 'viewer' }>(
      `/kb/${kbId}`,
    )
      .then((kb) => {
        setRole(kb.role);
        setKbName(kb.name);
        setKbDesc(kb.description);
        setRoleLoaded(true);
        setAccessError(null);
      })
      .catch((err: unknown) => {
        const message = err instanceof Error ? err.message : '加载失败';
        setAccessError(message);
        if (isUnauthorized(err)) router.push('/login');
      });
  }, [kbId, loadMembers, router]);

  const loadDocs = useCallback(async () => {
    try {
      setDocs(await api<Doc[]>(`/kb/${kbId}/documents`));
    } catch (err) {
      if (isUnauthorized(err)) router.push('/login');
    }
  }, [kbId, router]);

  useEffect(() => {
    void loadDocs();
  }, [loadDocs]);

  // 入库已转后台任务：有 PROCESSING/PENDING 文档时轮询到终态，刷新/慢入库都能看到结果
  const hasPending = (docs ?? []).some((d) => d.status === 'PROCESSING' || d.status === 'PENDING');
  useEffect(() => {
    if (!hasPending) return;
    const timer = setInterval(() => void loadDocs(), 3000);
    return () => clearInterval(timer);
  }, [hasPending, loadDocs]);

  // 引用跳转：带 ?doc=&chunk= 参数进来时自动打开并高亮
  useEffect(() => {
    const docId = search.get('doc');
    if (docId) {
      void openDoc(docId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search]);

  useEffect(() => {
    markRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeChunkId, activeDoc]);

  async function openDoc(docId: string) {
    try {
      const doc = await api<Doc>(`/kb/${kbId}/documents/${docId}`);
      setActiveDoc(doc);
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  async function upload() {
    if (files.length === 0 && !url.trim()) {
      setStatus('请选择文件或填写网页 URL');
      return;
    }
    const total = files.length + (url.trim() ? 1 : 0);
    const submitted: Array<{ id: string; label: string }> = [];
    const summaries: string[] = [];
    const failed: File[] = [];
    let done = 0;

    // 逐文件隔离失败：一个文件报错不拖垮整批，失败的留在队列里可单击重试
    for (const file of files) {
      done += 1;
      try {
        setStatus(`上传中（${done}/${total}）：${file.name}`);
        const form = new FormData();
        form.append('file', file);
        const doc = await apiUpload<Doc & { replacedCount?: number }>(
          `/kb/${kbId}/documents`,
          form,
          (pct) => {
            setUploadPct(pct);
            setStatus(`上传中（${done}/${total}）：${file.name} ${pct}%`);
          },
        );
        setUploadPct(null);
        const replaced = doc.replacedCount ? '（已替换同名旧版本）' : '';
        submitted.push({ id: doc.id, label: `${doc.filename}${replaced}` });
      } catch (err) {
        setUploadPct(null);
        failed.push(file);
        summaries.push(`${file.name} 上传失败：${(err as Error).message}`);
      }
    }
    if (url.trim()) {
      done += 1;
      try {
        setStatus(`抓取网页中（${done}/${total}）：${url.trim()}`);
        const form = new FormData();
        form.append('url', url.trim());
        const doc = await api<Doc>(`/kb/${kbId}/documents`, { method: 'POST', body: form });
        submitted.push({ id: doc.id, label: doc.filename });
      } catch (err) {
        summaries.push(`${url.trim()} 抓取失败：${(err as Error).message}`);
      }
    }

    // 入库在后台跑（大文档向量化耗时），轮询到终态再汇报结果
    let okCount = 0;
    if (submitted.length > 0) {
      setStatus(`解析入库中…（${submitted.length} 项）`);
      const finalDocs = await pollDocsSettled(submitted.map((s) => s.id));
      for (const item of submitted) {
        const doc = finalDocs.get(item.id);
        if (!doc) {
          summaries.push(`${item.label} 入库结果未知，请刷新查看`);
        } else if (doc.status === 'READY') {
          okCount += 1;
          summaries.push(`${item.label} 已入库：${doc.chunkCount} 个分块`);
        } else {
          summaries.push(`${item.label} 入库失败：${doc.errorMessage ?? doc.status}`);
        }
      }
    }

    setStatus(summaries.join('\n'));
    // 有失败必须如实报错，不能一律"完成 N 项入库"；失败文件留在队列便于重试
    const failCount = summaries.filter((s) => s.includes('失败')).length;
    if (failCount > 0) {
      toast('err', `${failCount} 项失败（成功 ${okCount} 项），失败项可重试`);
    } else {
      toast('ok', `完成 ${okCount} 项入库`);
      setUrl('');
    }
    setFiles(failed);
    await loadDocs();
  }

  /** 轮询后台入库到终态（READY/FAILED）；超时返回已知状态，不阻塞用户 */
  async function pollDocsSettled(ids: string[]): Promise<Map<string, Doc>> {
    const result = new Map<string, Doc>();
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline && result.size < ids.length) {
      try {
        const list = await api<Doc[]>(`/kb/${kbId}/documents`);
        for (const doc of list) {
          if (ids.includes(doc.id) && doc.status !== 'PROCESSING' && doc.status !== 'PENDING') {
            result.set(doc.id, doc);
          }
        }
      } catch {
        /* 网络抖动：下一轮再试 */
      }
      if (result.size < ids.length) await new Promise((r) => setTimeout(r, 1000));
    }
    return result;
  }

  function addFiles(list: FileList | File[] | null) {
    if (!list) return;
    const all = Array.from(list);
    const picked = all.filter((f) => /\.(txt|md|pdf)$/i.test(f.name));
    // 被过滤掉的文件必须显式告知，静默丢弃会让用户以为"少传了文件"
    const rejected = all.filter((f) => !/\.(txt|md|pdf)$/i.test(f.name));
    if (rejected.length > 0) {
      toast('err', `不支持：${rejected.map((f) => f.name).join('、')}（仅 .txt / .md / .pdf）`);
    }
    if (picked.length === 0) return;
    setFiles((prev) => [...prev, ...picked]);
  }

  async function retryDoc(docId: string) {
    setStatus('已重新提交入库，后台处理中…');
    try {
      await api<Doc>(`/kb/${kbId}/documents/${docId}/retry`, { method: 'POST' });
      await loadDocs();
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  async function saveKbInfo() {
    const name = editName.trim();
    if (!name) {
      toast('err', '名称不能为空');
      return;
    }
    try {
      await api(`/kb/${kbId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description: editDesc.trim() || undefined }),
      });
      setKbName(name);
      setKbDesc(editDesc.trim() || null);
      setEditing(false);
      toast('ok', '知识库已更新');
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function removeKb() {
    const ok = await confirm({
      title: '删除知识库',
      body: `确认删除「${kbName}」？其中的文档、向量分块与共享成员会一并删除，不可恢复。`,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/kb/${kbId}`, { method: 'DELETE' });
      toast('ok', '知识库已删除');
      router.push('/kb');
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function removeDoc(docId: string) {    const ok = await confirm({
      title: '删除文档',
      body: '确认删除该文档？其向量分块会一并清理，不可恢复。',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/kb/${kbId}/documents/${docId}`, { method: 'DELETE' });
      if (activeDoc?.id === docId) setActiveDoc(null);
      toast('ok', '文档已删除');
      await loadDocs();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  async function addMember() {
    const email = memberEmail.trim();
    if (!email) return;
    try {
      await api(`/kb/${kbId}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, role: memberRole }),
      });
      setMemberEmail('');
      await loadMembers();
    } catch (err) {
      setStatus((err as Error).message);
    }
  }

  async function changeMemberRole(memberId: string, nextRole: 'viewer' | 'editor') {
    try {
      await api(`/kb/${kbId}/members/${memberId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ role: nextRole }),
      });
      toast('ok', '角色已更新');
      await loadMembers();
    } catch (err) {
      toast('err', (err as Error).message);
      await loadMembers(); // 失败也刷新：下拉框停留在未生效的角色上会误导
    }
  }

  async function removeMember(memberId: string) {
    const ok = await confirm({
      title: '移除成员',
      body: '确认移除该成员？移除后其将无法访问此知识库。',
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/kb/${kbId}/members/${memberId}`, { method: 'DELETE' });
      toast('ok', '成员已移除');
      await loadMembers();
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  /** 成员自助退出共享（复用 DELETE /members/:id 的自退语义） */
  async function leaveKb(memberId: string) {
    const ok = await confirm({
      title: '退出共享',
      body: `确认退出「${kbName}」？退出后将无法访问该知识库，需重新被邀请。`,
      danger: true,
    });
    if (!ok) return;
    try {
      await api(`/kb/${kbId}/members/${memberId}`, { method: 'DELETE' });
      toast('ok', '已退出该知识库');
      router.push('/kb');
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  function renderViewer() {
    if (!activeDoc) {
      return <div className="hint">← 选择文档查看原文；在对话页点击引用【n】也会跳转到这里并高亮对应段落。</div>;
    }
    const text = activeDoc.content ?? '（无原文内容）';
    const active = activeDoc.chunks?.find((c) => c.id === activeChunkId);
    if (!active || active.startOffset == null || active.endOffset == null) {
      return <pre>{text}</pre>;
    }
    return (
      <pre>
        {text.slice(0, active.startOffset)}
        <mark ref={markRef as React.RefObject<HTMLElement>}>
          {text.slice(active.startOffset, active.endOffset)}
        </mark>
        {text.slice(active.endOffset)}
      </pre>
    );
  }

  if (!roleLoaded) {
    return (
      <div className="wrap">
        {accessError ? (
          <div className="card">
            <h2>
              <Link href="/kb">知识库</Link> / 无法访问
            </h2>
            <div className="status err">
              该知识库不存在，或你没有访问权限。
            </div>
            <Link className="inline secondary" href="/kb">返回知识库列表</Link>
          </div>
        ) : (
          <div className="card">
            <h2>
              <Link href="/kb">知识库</Link> / 文档管理
            </h2>
            <div className="hint">正在加载知识库…</div>
          </div>
        )}
      </div>
    );
  }

  // 冷启动桥梁：建好库/传完文档后一键跳到"就此库提问"，不让用户自己找路
  async function startAsk() {
    try {
      const conv = await api<{ id: string }>('/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ knowledgeBaseId: kbId }),
      });
      router.push(`/chat/${conv.id}`);
    } catch (err) {
      toast('err', (err as Error).message);
    }
  }

  return (
    <div className="wrap">
      <div className="card">
        <h2>
          <Link href="/kb">知识库</Link> / {kbName || '文档管理'}
          <span className="badge" style={{ marginLeft: 12 }}>{ROLE_LABEL[role]}</span>
          <button className="inline" style={{ marginLeft: 12 }} onClick={() => void startAsk()}>
            提问
          </button>
          <Link className="inline secondary" style={{ marginLeft: 8 }} href={`/kb/${kbId}/playground`}>
            检索测试台
          </Link>
          {role === 'owner' && !editing && (
            <>
              <button
                className="inline secondary"
                style={{ marginLeft: 8 }}
                onClick={() => {
                  setEditName(kbName);
                  setEditDesc(kbDesc ?? '');
                  setEditing(true);
                }}
              >
                改名
              </button>
              <button className="inline danger" style={{ marginLeft: 8 }} onClick={() => void removeKb()}>
                删除
              </button>
            </>
          )}
        </h2>
        {editing && (
          <div style={{ marginBottom: 12 }}>
            <label htmlFor="kb-edit-name">名称</label>
            <input
              id="kb-edit-name"
              value={editName}
              maxLength={64}
              onChange={(e) => setEditName(e.target.value)}
            />
            <label htmlFor="kb-edit-desc">描述</label>
            <input
              id="kb-edit-desc"
              value={editDesc}
              maxLength={500}
              placeholder="选填"
              onChange={(e) => setEditDesc(e.target.value)}
            />
            <div className="toolbar" style={{ marginTop: 10 }}>
              <button className="inline" onClick={() => void saveKbInfo()}>保存</button>
              <button className="inline secondary" onClick={() => setEditing(false)}>取消</button>
            </div>
          </div>
        )}
        {kbDesc && !editing && <div className="hint" style={{ marginTop: -6 }}>{kbDesc}</div>}
        {canWrite ? (
          <>
            <div
              className={`dropzone ${dragOver ? 'over' : ''}`}
              onClick={() => document.getElementById('kb-file-input')?.click()}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                addFiles(e.dataTransfer.files);
              }}
            >
              拖拽 .txt / .md / .pdf 到此处，或点击选择文件（可多选）
            </div>
            <input
              id="kb-file-input"
              type="file"
              accept=".txt,.md,.pdf"
              multiple
              style={{ display: 'none' }}
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
            {files.length > 0 && (
              <div className="hint">
                待上传：{files.map((f) => f.name).join('、')}
                <button className="inline secondary" style={{ marginLeft: 8 }} onClick={() => setFiles([])}>
                  清空
                </button>
              </div>
            )}
            <label>或抓取网页正文</label>
            <div className="row">
              <input
                placeholder="https://example.com/article"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
              />
              <button className="inline" onClick={() => void upload()}>
                上传并入库{files.length > 1 ? `（${files.length} 个文件）` : ''}
              </button>
            </div>
            {uploadPct !== null && (
              <div className="bar-row">
                <div className="bar-track">
                  <div className="bar-fill" style={{ width: `${uploadPct}%` }} />
                </div>
                <div className="bar-val">{uploadPct}%</div>
              </div>
            )}
            <div className="hint">
              支持 .txt / .md / .pdf（≤2MB，可多选）与网页 URL；同名文件视为新版本自动替换；
              入库后自动分块向量化，失败可重试。
            </div>
          </>
        ) : (
          <div className="hint">你以只读身份访问该知识库，可检索问答与查看原文，不能修改文档。</div>
        )}
        {status && (
          <div className="status" style={{ whiteSpace: 'pre-line' }}>
            {status}
          </div>
        )}
      </div>

      {/* 冷启动桥梁：有可检索文档时，把"去提问"顶到最显眼的位置 */}
      {(docs ?? []).some((d) => d.status === 'READY') && (
        <div className="card next-step">
          <div className="grow">
            <strong>文档已就绪，试着问一句</strong>
            <div className="hint">回答会带引用角标，点角标可跳回原文高亮验证。</div>
          </div>
          <button className="btn" onClick={() => void startAsk()}>
            就此知识库提问
          </button>
        </div>
      )}

      <div className="doc-layout">
        <div className="card">
          <h2>文档列表（{docs === null ? '…' : docs.length}）</h2>
          {docs === null && <Skeleton lines={3} />}
          {docs !== null && docs.length === 0 && (
            <div className="hint">
              还没有文档——上传 .txt / .md / .pdf 或抓取网页，入库后即可提问。
            </div>
          )}
          {(docs ?? []).map((doc) => (
            <div key={doc.id} className="list-item">
              <div className="grow" style={{ cursor: 'pointer' }} onClick={() => void openDoc(doc.id)}>
                <div className="title">{doc.filename}</div>
                <div className="meta">
                  {doc.chunkCount} 分块 ·{' '}
                  <span className={`badge ${doc.status === 'READY' ? '' : 'gray'}`}>
                    {STATUS_LABEL[doc.status] ?? doc.status}
                  </span>
                </div>
                {doc.status === 'FAILED' && doc.errorMessage && (
                  <div className="meta">{doc.errorMessage}</div>
                )}
              </div>
              {canWrite && doc.status !== 'READY' && (
                <button className="inline" onClick={() => void retryDoc(doc.id)}>
                  {doc.status === 'FAILED' ? '重试' : '强制重跑'}
                </button>
              )}
              {canWrite && (
                <button className="inline danger" onClick={() => void removeDoc(doc.id)}>删除</button>
              )}
            </div>
          ))}
        </div>
        <div className="viewer">
          <h2 style={{ marginTop: 0 }}>{activeDoc ? `原文：${activeDoc.filename}` : '原文查看器'}</h2>
          {renderViewer()}
        </div>
      </div>

      <div className="card">
        <h2>成员（{members === null ? '…' : members.length}）</h2>
        {members === null && <Skeleton lines={2} />}
        {(members ?? []).map((member) => (
          <div key={member.id} className="list-item">
            <div className="grow">
              <div className="title">{member.name || member.email}</div>
              <div className="meta">{member.email}</div>
            </div>
            {role === 'owner' && member.role !== 'owner' ? (
              <>
                <select
                  value={member.role}
                  onChange={(e) => void changeMemberRole(member.id, e.target.value as 'viewer' | 'editor')}
                >
                  <option value="viewer">只读</option>
                  <option value="editor">可编辑</option>
                </select>
                <button className="inline danger" onClick={() => void removeMember(member.id)}>移除</button>
              </>
            ) : member.role !== 'owner' && member.userId && member.userId === myUserId ? (
              <>
                <span className="badge gray">{ROLE_LABEL[member.role]}</span>
                {/* 自退：API 早已支持（非 owner 可删自己），UI 之前只给 owner 渲染移除 */}
                <button className="inline secondary" onClick={() => void leaveKb(member.id)}>退出</button>
              </>
            ) : (
              <span className="badge gray">{ROLE_LABEL[member.role]}</span>
            )}
          </div>
        ))}
        {role === 'owner' ? (
          <>
            <label>邀请成员（需已注册邮箱）</label>
            <div className="row">
              <input
                placeholder="colleague@example.com"
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
              />
              <select value={memberRole} onChange={(e) => setMemberRole(e.target.value as 'viewer' | 'editor')}>
                <option value="viewer">只读</option>
                <option value="editor">可编辑</option>
              </select>
              <button className="inline" onClick={() => void addMember()}>添加</button>
            </div>
            <div className="hint">只读成员可检索问答与查看原文；可编辑成员还可上传、删除文档。</div>
          </>
        ) : (
          <div className="hint">成员由知识库所有者管理。</div>
        )}
      </div>
    </div>
  );
}
