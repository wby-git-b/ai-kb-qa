import { compare, hash } from 'bcryptjs';

const BCRYPT_COST = 10;

export async function hashPassword(password: string): Promise<string> {
  return hash(password, BCRYPT_COST);
}

export async function verifyPassword(
  password: string,
  passwordHash: string,
): Promise<boolean> {
  return compare(password, passwordHash);
}

/** 密码强度提示：长度为主、字符多样性加成（注册/设置共用） */
export function passwordStrength(pw: string): { label: string; color: string } | null {
  if (!pw) return null;
  const variety = [/[a-z]/, /[A-Z]/, /\d/, /[^\w]/].filter((r) => r.test(pw)).length;
  if (pw.length < 8) return { label: '强度：弱（至少 8 位）', color: 'var(--err)' };
  if (pw.length >= 12 && variety >= 2) return { label: '强度：强', color: 'var(--ok)' };
  return { label: '强度：中（建议 12 位以上、混合大小写与数字）', color: 'var(--muted)' };
}
