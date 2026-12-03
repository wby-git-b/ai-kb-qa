
/** URL 抓取（网页入库）的 SSRF 防护 */

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'metadata',
  'metadata.google.internal',
  'instance-data',
]);

/** 只允许 http/https，且不得携带 userinfo */
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

export type UrlResolver = (hostname: string) => Promise<string[]>;

export interface UrlGuardOptions {
  /** DNS 解析器（必填，由运行环境注入：Node/测试替身） */
  resolve?: UrlResolver;
  /** 仅测试/内网部署时放行私网地址 */
  allowPrivate?: boolean;
}

export class BlockedUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedUrlError';
  }
}

function ipv4ToBytes(ip: string): number[] | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  const bytes = parts.map((p) => {
    if (!/^\d{1,3}$/.test(p)) return -1;
    const n = Number(p);
    return n >= 0 && n <= 255 ? n : -1;
  });
  return bytes.some((b) => b < 0) ? null : bytes;
}

/** 判断 IPv4 是否属于不可访问的公网（私网/回环/链路本地/保留/组播） */
export function isBlockedIPv4(ip: string): boolean {
  const b = ipv4ToBytes(ip);
  if (!b) return true;
  const [a, c] = [b[0], b[1]];

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10/8
  if (a === 127) return true; // 回环
  if (a === 169 && c === 254) return true; // 链路本地 + 云元数据 169.254.169.254
  if (a === 172 && c >= 16 && c <= 31) return true; // 172.16/12
  if (a === 192 && c === 168) return true; // 192.168/16
  if (a === 100 && c >= 64 && c <= 127) return true; // CGNAT 100.64/10
  if (a === 192 && c === 0) return true; // 192.0.0/24 / 192.0.2/24 文档段
  if (a === 198 && (c === 18 || c === 19)) return true; // 基准测试段
  if (a === 198 && c === 51 && b[2] === 100) return true; // TEST-NET-2
  if (a === 203 && c === 0 && b[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // 组播 + 保留 + 广播
  return false;
}

function expandIPv6(ip: string): number[] | null {
  let clean = ip.split('%')[0];

  // 点分十进制后缀（如 ::ffff:8.8.8.8）先转成两个 16 位组
  const lastColon = clean.lastIndexOf(':');
  const dottedTail = clean.slice(lastColon + 1);
  if (dottedTail.includes('.')) {
    const v4 = ipv4ToBytes(dottedTail);
    if (!v4) return null;
    const hi = ((v4[0] << 8) | v4[1]).toString(16);
    const lo = ((v4[2] << 8) | v4[3]).toString(16);
    clean = `${clean.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = clean.split('::');
  if (halves.length > 2) return null;

  const parseGroup = (group: string): number[] | null => {
    if (group === '') return [];
    const out: number[] = [];
    for (const part of group.split(':')) {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      const n = parseInt(part, 16);
      out.push((n >> 8) & 0xff, n & 0xff);
    }
    return out;
  };

  const head = parseGroup(halves[0] ?? '');
  const tail = halves.length === 2 ? parseGroup(halves[1] ?? '') : [];
  if (!head || !tail) return null;

  if (halves.length === 1) return head.length === 16 ? head : null;

  const zeros = 16 - head.length - tail.length;
  if (zeros < 0) return null;
  return [...head, ...new Array(zeros).fill(0), ...tail];
}

/** 判断 IPv6 是否不可访问（回环/未指定/ULA/链路本地/组播，含 IPv4 映射地址） */
export function isBlockedIPv6(ip: string): boolean {
  const bytes = expandIPv6(ip);
  if (!bytes) return true;

  // IPv4 映射：::ffff:a.b.c.d
  const mapped =
    bytes.slice(0, 10).every((b) => b === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
  if (mapped) {
    return isBlockedIPv4(bytes.slice(12).join('.'));
  }

  const isLoopback = bytes.slice(0, 15).every((b) => b === 0) && bytes[15] === 1;
  const isUnspecified = bytes.every((b) => b === 0);
  if (isLoopback || isUnspecified) return true;

  if ((bytes[0] & 0xfe) === 0xfc) return true; // fc00::/7 ULA
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true; // fe80::/10 链路本地
  if (bytes[0] === 0xff) return true; // ff00::/8 组播
  return false;
}

export function isBlockedAddress(ip: string): boolean {
  if (ip.includes(':')) return isBlockedIPv6(ip);
  return isBlockedIPv4(ip);
}


/**
 * 校验外部抓取地址：协议白名单 + 主机名黑名单 + DNS 解析后拒绝内网地址。
 * 返回规范化后的 URL；被拒绝时抛出 BlockedUrlError（调用方转 400）。
 */
export async function assertSafeHttpUrl(
  raw: string,
  options: UrlGuardOptions = {},
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new BlockedUrlError('URL 格式不正确');
  }

  if (!ALLOWED_PROTOCOLS.has(url.protocol)) {
    throw new BlockedUrlError('仅支持 http / https 协议');
  }
  if (url.username || url.password) {
    throw new BlockedUrlError('URL 不允许携带账号密码');
  }

  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname) {
    throw new BlockedUrlError('URL 缺少主机名');
  }
  if (BLOCKED_HOSTNAMES.has(hostname) || hostname.endsWith('.localhost')) {
    throw new BlockedUrlError('不允许访问本机地址');
  }

  if (options.allowPrivate) return url;

  // 主机名本身就是 IP 时直接判定（URL 已把 2130706433 之类的写法规范化）
  if (/^[\d.]+$/.test(hostname) || hostname.includes(':')) {
    if (isBlockedAddress(hostname)) {
      throw new BlockedUrlError('不允许访问内网地址');
    }
    return url;
  }

  if (!options.resolve) {
    // fail-closed：无法解析域名就拒绝，避免绕过校验
    throw new BlockedUrlError('未配置 DNS 解析器，无法校验目标地址');
  }
  let addresses: string[];
  try {
    addresses = await options.resolve(hostname);
  } catch {
    throw new BlockedUrlError('域名解析失败');
  }
  if (addresses.length === 0) {
    throw new BlockedUrlError('域名解析失败');
  }
  if (addresses.some((ip) => isBlockedAddress(ip))) {
    throw new BlockedUrlError('不允许访问内网地址');
  }
  return url;
}
