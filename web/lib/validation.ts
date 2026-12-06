import { BadRequestError } from '@ai-kb/core';
import { z } from 'zod';

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .refine((v) => EMAIL_RE.test(v), { message: '邮箱格式不正确' });

export const registerSchema = z
  .object({
    email,
    password: z.string().min(8, '密码至少 8 位').max(128, '密码最长 128 位'),
    name: z.string().trim().max(50, '昵称最长 50 字').optional(),
  })
  .strict();

export const loginSchema = z
  .object({
    email,
    password: z.string().min(1, '密码必填').max(128),
  })
  .strict();

export const createKbSchema = z
  .object({
    name: z.string().trim().min(1, '名称必填').max(64, '名称最长 64 字'),
    description: z.string().trim().max(500, '描述最长 500 字').optional(),
  })
  .strict();

export const updateKbSchema = z
  .object({
    name: z.string().trim().min(1).max(64).optional(),
    description: z.string().trim().max(500).optional(),
  })
  .strict();

export const addMemberSchema = z
  .object({
    email,
    role: z.enum(['viewer', 'editor'], { message: '角色必须是 viewer / editor' }),
  })
  .strict();

export const updateMemberSchema = z
  .object({
    role: z.enum(['viewer', 'editor'], { message: '角色必须是 viewer / editor' }),
  })
  .strict();

export const createConversationSchema = z
  .object({
    knowledgeBaseId: z.uuid('知识库 ID 不合法').optional(),
    title: z.string().trim().max(60).optional(),
  })
  .strict();

export const updateConversationSchema = z
  .object({
    title: z.string().trim().min(1, '标题不能为空').max(60, '标题最长 60 字'),
  })
  .strict();

export const updateMeSchema = z
  .object({
    name: z.string().trim().max(50, '昵称最长 50 字').optional(),
    currentPassword: z.string().min(1).max(128).optional(),
    newPassword: z.string().min(8, '新密码至少 8 位').max(128, '新密码最长 128 位').optional(),
    prefs: z
      .object({
        mode: z.enum(['auto', 'rag', 'agentic', 'pi'], { message: '引擎必须是 auto/rag/agentic/pi' }).optional(),
        topK: z.number().int('Top K 必须是整数').min(1, 'Top K 最小 1').max(20, 'Top K 最大 20').optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine((v) => v.name !== undefined || v.newPassword !== undefined || v.prefs !== undefined, {
    message: '没有需要更新的字段',
  })
  .refine((v) => !v.newPassword || v.currentPassword, {
    message: '修改密码需要提供当前密码',
  });

/** 创建 API Key：名称仅展示用，帮用户在列表里分辨 */
export const createApiKeySchema = z
  .object({
    name: z.string().trim().min(1, '名称必填').max(50, '名称最长 50 字'),
  })
  .strict();

/** 检索测试台：显式传参覆盖默认 topK / 分数阈值 */
export const retrieveSchema = z
  .object({
    query: z.string().trim().min(1, '查询不能为空').max(500, '查询最长 500 字'),
    topK: z.coerce.number().int().min(1).max(20).optional(),
    minScore: z.coerce.number().min(0).max(1).optional(),
    filename: z.string().trim().max(200).optional(),
    dateFrom: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式 YYYY-MM-DD').optional(),
    dateTo: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式 YYYY-MM-DD').optional(),
  })
  .strict();

/**
 * 校验失败的统一错误：顶层 message 直接用第一个字段的具体提示
 * （如"邮箱格式不正确"），不给调用方甩"请求参数有误"式的黑盒；
 * details.fields 保留全部字段级问题供表单就地渲染。
 */
export function paramInvalidError(error: z.ZodError): BadRequestError {
  const fields = error.issues.map((i) => ({
    path: i.path.join('.'),
    message: i.message,
  }));
  return new BadRequestError(fields[0]?.message ?? '请求参数有误', 'param_invalid', { fields });
}

/** 解析并校验请求体；失败抛 400（错误码 param_invalid，details 带字段级问题） */
export async function parseJsonBody<S extends z.ZodType>(
  req: Request,
  schema: S,
): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    throw new BadRequestError('请求体必须是合法 JSON', 'invalid_json');
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    throw paramInvalidError(result.error);
  }
  return result.data;
}

/** 校验 query string 参数（字符串形式） */
export function parseIntParam(
  value: string | null,
  { name, min, max, fallback }: { name: string; min: number; max: number; fallback: number },
): number {
  if (value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new BadRequestError(`${name} 必须是 ${min}-${max} 之间的整数`, 'param_invalid');
  }
  return n;
}
