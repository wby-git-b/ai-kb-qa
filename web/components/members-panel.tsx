'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { api } from '@/lib/client';
import { copyToClipboard } from '@/lib/clipboard';
import { formatDate } from '@/lib/format';
import { ROLE_LABEL } from '@/lib/labels';
import { useConfirm } from '@/components/confirm';
import Skeleton from '@/components/skeleton';
import { useToast } from '@/components/toast';

interface Member {
  id: string;
  /** 账号 id：识别"自己那一行"（成员记录 id 与账号 id 不同） */
  userId?: string;
  role: 'owner' | 'viewer' | 'editor';
  email: string;
  name: string | null;
}

interface Invite {
  id: string;
  email: string;
  role: 'viewer' | 'editor';
  invitePath: string;
  createdAt: string;
  expiresAt: string;
}

interface Props {
  kbId: string;
  kbName: string;
  role: 'owner' | 'editor' | 'viewer';
}

/**
 * 知识库成员卡：成员列表 + 邀请（已注册直接加，未注册生成邀请链接）+ 待接受管理。
 * 从 kb/[id]/page.tsx 拆出——邀请/角色/自退逻辑都在这，页面只管文档。
 */
export default function MembersPanel({ kbId, kbName, role }: Props) {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const [members, setMembers] = useState<Member[] | null>(null);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<'viewer' | 'editor'>('viewer');
  const [invites, setInvites] = useState<Invite[] | null>(null);
  /** 刚生成的邀请链接：展示给 owner 复制转发 */
  const [inviteLink, setInviteLink] = useState<{ email: string; invitePath: string } | null>(null);
  const [err, setErr] = useState('');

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

  const loadInvites = useCallback(async () => {
    // token 是能力凭证，仅 owner 可见；role 加载完前不拉
    if (role !== 'owner') return;
    try {
      const data = await api<{ invitations: Invite[] }>(`/kb/${kbId}/invites`);
      setInvites(data.invitations);
    } catch {
      // 邀请列表失败不阻塞成员管理
    }
  }, [kbId, role]);

  useEffect(() => {
    void loadMembers();
    void loadInvites();
  }, [loadMembers, loadInvites]);

  async function addMember() {
    const email = memberEmail.trim();
    if (!email) return;
    setErr('');
    setInviteLink(null);
    try {
      const res = await api<{ type: 'member' | 'invitation'; email: string; invitePath?: string }>(
        `/kb/${kbId}/members`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, role: memberRole }),
        },
      );
      setMemberEmail('');
      if (res.type === 'invitation' && res.invitePath) {
        setInviteLink({ email: res.email, invitePath: res.invitePath });
        toast('ok', '已生成邀请链接，发给对方即可加入');
      } else {
        toast('ok', '成员已添加');
      }
      await Promise.all([loadMembers(), loadInvites()]);
    } catch (error) {
      setErr((error as Error).message);
    }
  }

  async function copyLink(invitePath: string) {
    const ok = await copyToClipboard(window.location.origin + invitePath);
    toast(ok ? 'ok' : 'err', ok ? '邀请链接已复制' : '复制失败，请手动复制');
  }

  async function revokeInvite(inviteId: string) {
    const ok = await confirm({ title: '撤销邀请', body: '撤销后该邀请链接立即失效。', danger: true });
    if (!ok) return;
    try {
      await api(`/kb/${kbId}/invites/${inviteId}`, { method: 'DELETE' });
      toast('ok', '邀请已撤销');
      await loadInvites();
    } catch (error) {
      toast('err', (error as Error).message);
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
    } catch (error) {
      toast('err', (error as Error).message);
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
    } catch (error) {
      toast('err', (error as Error).message);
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
    } catch (error) {
      toast('err', (error as Error).message);
    }
  }

  return (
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
          <label>邀请成员（未注册邮箱也能邀请）</label>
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
          {err && <div className="status err">{err}</div>}
          {inviteLink && (
            <div className="invite-link">
              <div className="hint">
                {inviteLink.email} 还没有账号。已生成邀请链接（7 天有效），对方注册/登录后自动加入：
              </div>
              <div className="row">
                <input
                  readOnly
                  value={inviteLink.invitePath}
                  onFocus={(e) => e.currentTarget.select()}
                  aria-label="邀请链接"
                />
                <button className="inline secondary" onClick={() => void copyLink(inviteLink.invitePath)}>
                  复制链接
                </button>
              </div>
            </div>
          )}
          {invites !== null && invites.length > 0 && (
            <>
              <label>待接受（{invites.length}）</label>
              {invites.map((inv) => (
                <div key={inv.id} className="list-item">
                  <div className="grow">
                    <div className="title">{inv.email}</div>
                    <div className="meta">
                      {ROLE_LABEL[inv.role]} ·{' '}
                      {new Date(inv.expiresAt).getTime() < Date.now()
                        ? '已过期，需重新邀请'
                        : `${formatDate(inv.expiresAt)} 前有效`}
                    </div>
                  </div>
                  <button className="inline secondary" onClick={() => void copyLink(inv.invitePath)}>
                    复制链接
                  </button>
                  <button className="inline danger" onClick={() => void revokeInvite(inv.id)}>撤销</button>
                </div>
              ))}
            </>
          )}
          <div className="hint">
            只读成员可检索问答与查看原文；可编辑成员还可上传、删除文档。已注册用户直接生效，未注册邮箱生成邀请链接。
          </div>
        </>
      ) : (
        <div className="hint">成员由知识库所有者管理。</div>
      )}
    </div>
  );
}
