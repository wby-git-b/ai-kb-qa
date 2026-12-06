import { randomBytes } from 'node:crypto';

/** 邀请链接有效期（天） */
export const INVITE_TTL_DAYS = 7;

/** 邀请 token：24 字节 base64url，空间够大不可枚举 */
export function newInviteToken(): string {
  return randomBytes(24).toString('base64url');
}

/** 邀请过期时间：默认 7 天 */
export function inviteExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

/** 邀请落地页路径（前端据此拼绝对链接给用户复制） */
export function invitePath(token: string): string {
  return `/invite/${token}`;
}
