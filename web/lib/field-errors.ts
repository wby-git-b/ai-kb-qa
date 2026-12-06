/**
 * 表单字段级错误：服务端 400 的 details.fields（[{ path, message }]）→ { email: '邮箱格式不正确' }。
 * message 由服务端校验规则（lib/validation）统一给，前端只做映射与就地渲染。
 */
export function fieldErrorsOf(details: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof details !== 'object' || details === null) return out;
  const fields = (details as { fields?: unknown }).fields;
  if (!Array.isArray(fields)) return out;
  for (const f of fields) {
    if (typeof f !== 'object' || f === null) continue;
    const { path, message } = f as { path?: unknown; message?: unknown };
    // 同字段只保留第一条，不堆叠同义提示
    if (typeof path === 'string' && path && typeof message === 'string' && !(path in out)) {
      out[path] = message;
    }
  }
  return out;
}
