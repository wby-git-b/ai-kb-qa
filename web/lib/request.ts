/**
 * 取客户端 IP，用于匿名限流。
 * X-Forwarded-For 可被客户端伪造——只有显式声明处于可信反代之后（TRUSTED_PROXY=1）
 * 才采信；直连部署时退化为固定标识，配合按账号维度的限流桶兜底。
 */
export function clientIp(req: Request): string {
  if (process.env.TRUSTED_PROXY === '1') {
    const forwarded = req.headers.get('x-forwarded-for');
    if (forwarded) {
      const first = forwarded.split(',')[0]?.trim();
      if (first) return first;
    }
    return req.headers.get('x-real-ip') ?? 'unknown';
  }
  return 'direct';
}
