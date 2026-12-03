import { describe, expect, it } from 'vitest';
import {
  assertSafeHttpUrl,
  BlockedUrlError,
  isBlockedAddress,
  isBlockedIPv4,
  isBlockedIPv6,
} from '@ai-kb/core';

const resolveTo = (addresses: string[]) => async () => addresses;

describe('isBlockedIPv4', () => {
  it('拦截私网 / 回环 / 链路本地 / 云元数据', () => {
    for (const ip of [
      '127.0.0.1',
      '10.0.0.1',
      '172.16.0.1',
      '192.168.1.1',
      '169.254.169.254',
      '100.64.0.1',
      '0.0.0.0',
      '224.0.0.1',
    ]) {
      expect(isBlockedIPv4(ip), ip).toBe(true);
    }
  });

  it('放行公网地址', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '203.0.114.1']) {
      expect(isBlockedIPv4(ip), ip).toBe(false);
    }
  });

  it('非法 IPv4 按阻断处理', () => {
    expect(isBlockedIPv4('999.1.1.1')).toBe(true);
  });
});

describe('isBlockedIPv6', () => {
  it('拦截回环 / ULA / 链路本地 / 组播', () => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1']) {
      expect(isBlockedIPv6(ip), ip).toBe(true);
    }
  });

  it('拦截 IPv4 映射地址', () => {
    expect(isBlockedIPv6('::ffff:127.0.0.1')).toBe(true);
    expect(isBlockedIPv6('::ffff:8.8.8.8')).toBe(false);
  });

  it('放行公网 IPv6', () => {
    expect(isBlockedIPv6('2606:4700:4700::1111')).toBe(false);
  });
});

describe('isBlockedAddress', () => {
  it('按协议族分派', () => {
    expect(isBlockedAddress('127.0.0.1')).toBe(true);
    expect(isBlockedAddress('::1')).toBe(true);
    expect(isBlockedAddress('8.8.8.8')).toBe(false);
  });
});

describe('assertSafeHttpUrl', () => {
  it('拒绝非 http(s) 协议', async () => {
    await expect(assertSafeHttpUrl('file:///etc/passwd')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
    await expect(assertSafeHttpUrl('gopher://example.com')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
  });

  it('拒绝携带账号密码的 URL', async () => {
    await expect(
      assertSafeHttpUrl('http://user:pass@example.com'),
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('拒绝 localhost 与内网 IP 字面量', async () => {
    await expect(assertSafeHttpUrl('http://localhost:3000')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
    await expect(assertSafeHttpUrl('http://127.0.0.1/')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
    await expect(
      assertSafeHttpUrl('http://169.254.169.254/latest/meta-data'),
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('缺少 DNS 解析器时 fail-closed（不允许裸放行域名）', async () => {
    await expect(assertSafeHttpUrl('https://example.com')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
  });

  it('规范化十进制 IP 写法后仍能拦截', async () => {
    // http://2130706433 会被 URL 规范化为 127.0.0.1
    await expect(assertSafeHttpUrl('http://2130706433/')).rejects.toBeInstanceOf(
      BlockedUrlError,
    );
  });

  it('域名解析到内网地址时拒绝', async () => {
    await expect(
      assertSafeHttpUrl('http://internal.example.com', {
        resolve: resolveTo(['10.0.0.8']),
      }),
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('域名解析到公网地址时放行', async () => {
    const url = await assertSafeHttpUrl('https://example.com/docs', {
      resolve: resolveTo(['93.184.216.34']),
    });
    expect(url.hostname).toBe('example.com');
  });

  it('解析失败按阻断处理', async () => {
    await expect(
      assertSafeHttpUrl('http://nope.invalid', {
        resolve: async () => {
          throw new Error('ENOTFOUND');
        },
      }),
    ).rejects.toBeInstanceOf(BlockedUrlError);
  });

  it('allowPrivate 仅用于受控内网部署', async () => {
    const url = await assertSafeHttpUrl('http://127.0.0.1/', { allowPrivate: true });
    expect(url.hostname).toBe('127.0.0.1');
  });
});
