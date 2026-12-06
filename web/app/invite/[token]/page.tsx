'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { formatDate } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/labels';
import { useToast } from '@/components/toast';

interface InvitePreview {
  valid: boolean;
  reason?: string;
  kbName: string;
  email: string;
  role: 'viewer' | 'editor';
  expiresAt: string;
}

interface Me {
  id: string;
  email: string;
  name?: string | null;
}

/**
 * 邀请落地页（公开）：登录/注册前先亮明"谁邀请、去哪个库、什么角色"，
 * 接受绑定受邀邮箱本人——链接转发给路人也无法入伙。
 */
export default function InvitePage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const toast = useToast();
  // undefined = 加载中；null = 无效链接
  const [invite, setInvite] = useState<InvitePreview | null | undefined>(undefined);
  // undefined = 加载中；null = 未登录
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [accepting, setAccepting] = useState(false);

  const nextPath = `/invite/${token}`;
  const emailQs = encodeURIComponent(invite?.email ?? '');
  const loginHref = `/login?next=${encodeURIComponent(nextPath)}&email=${emailQs}`;
  const registerHref = `/register?next=${encodeURIComponent(nextPath)}&email=${emailQs}`;

  useEffect(() => {
    api<InvitePreview>(`/invites/${token}`)
      .then(setInvite)
      .catch(() => setInvite(null));
    api<Me>('/auth/me')
      .then(setMe)
      // 未登录与其它异常都按未登录处理：落地页照样能浏览，只是先去登录
      .catch(() => setMe(null));
  }, [token]);

  async function accept() {
    setAccepting(true);
    try {
      const res = await api<{ knowledgeBaseId: string; kbName: string; alreadyMember: boolean }>(
        `/invites/${token}`,
        { method: 'POST' },
      );
      toast('ok', res.alreadyMember ? '你已是该知识库成员' : `已加入「${res.kbName}」`);
      router.push(`/kb/${res.knowledgeBaseId}`);
      router.refresh();
    } catch (err) {
      toast('err', (err as Error).message);
    } finally {
      setAccepting(false);
    }
  }

  /** 退出当前账号，换受邀邮箱登录 */
  async function switchAccount() {
    try {
      await api('/auth/logout', { method: 'POST' });
    } catch {
      // 登出失败也继续走登录页，避免卡死
    }
    router.push(loginHref);
  }

  if (invite === undefined) {
    return (
      <div className="wrap" style={{ maxWidth: 420 }}>
        <div className="card">
          <h2>邀请</h2>
          <div className="hint">加载中…</div>
        </div>
      </div>
    );
  }

  if (invite === null) {
    return (
      <div className="wrap" style={{ maxWidth: 420 }}>
        <div className="card">
          <h2>邀请</h2>
          <div className="status err">邀请链接无效或已被使用</div>
          <div className="hint">
            可能已被撤销、已被接受，或链接不完整。<Link href="/">回到首页</Link>
          </div>
        </div>
      </div>
    );
  }

  const matched = me && me.email.toLowerCase() === invite.email.toLowerCase();

  return (
    <div className="wrap" style={{ maxWidth: 420 }}>
      <div className="card">
        <h2>邀请加入知识库</h2>
        <div style={{ fontSize: 18, fontWeight: 600, margin: '4px 0 8px' }}>「{invite.kbName}」</div>
        <div className="hint">
          受邀邮箱 {invite.email} · 角色 {ROLE_LABEL[invite.role]} ·{' '}
          {formatDate(invite.expiresAt)} 前有效
        </div>

        {!invite.valid ? (
          <div className="status err">邀请链接已过期，请让知识库所有者重新邀请</div>
        ) : me === undefined ? (
          <div className="hint">检查登录状态…</div>
        ) : matched ? (
          <button disabled={accepting} onClick={() => void accept()}>
            {accepting ? '加入中…' : '接受邀请'}
          </button>
        ) : me ? (
          <>
            <div className="status err">
              当前登录的是 {me.email}，而该邀请发给 {invite.email}——请用受邀邮箱登录后接受
            </div>
            <button onClick={() => void switchAccount()}>退出并切换账号</button>
          </>
        ) : (
          <>
            <button onClick={() => router.push(loginHref)}>登录并加入</button>
            <button className="secondary" style={{ marginTop: 8 }} onClick={() => router.push(registerHref)}>
              注册并加入
            </button>
            <div className="hint">
              请使用受邀邮箱 {invite.email} 登录或注册，接受时会校验邮箱。
            </div>
          </>
        )}
      </div>
    </div>
  );
}
