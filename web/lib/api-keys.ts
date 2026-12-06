import { createHash, randomBytes } from 'node:crypto';

/** API Key 前缀：一眼识别 + 列表里分辨（不承担安全职责，全量哈希才是） */
const KEY_PREFIX = 'ak_';
/** prefix 字段展示长度：ak_ + 4 位，如 ak_A1b2 */
const PREFIX_LEN = 7;

export function hashApiKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/** 生成 API Key：明文仅创建时返回一次，库里只存 sha256 */
export function generateApiKey(): { key: string; keyHash: string; prefix: string } {
  const key = `${KEY_PREFIX}${randomBytes(24).toString('base64url')}`;
  return { key, keyHash: hashApiKey(key), prefix: key.slice(0, PREFIX_LEN) };
}

/** 呈现的 key 形如 Bearer ak_... 才值得去查库 */
export function looksLikeApiKey(token: string): boolean {
  return token.startsWith(KEY_PREFIX) && token.length > PREFIX_LEN;
}
