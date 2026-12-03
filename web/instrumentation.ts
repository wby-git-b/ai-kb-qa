/**
 * 服务启动时的 fail-fast 校验：密钥缺失/维度不一致时直接让进程起不来，
 * 避免"悄悄用 dev 默认值"导致 token 可被伪造。
 */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;
  if (process.env.SKIP_ENV_VALIDATION === '1') return;

  const { getEnv } = await import('./lib/env');
  try {
    getEnv();
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    throw err;
  }
}
