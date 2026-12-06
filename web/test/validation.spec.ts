import { AppError } from '@ai-kb/core';
import { describe, expect, it } from 'vitest';
import { fieldErrorsOf } from '../lib/field-errors';
import { DEFAULT_PREFS, normalizePrefs } from '../lib/prefs';
import { parseJsonBody, registerSchema, updateMeSchema } from '../lib/validation';

function jsonReq(body: unknown): Request {
  return new Request('http://localhost/api/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

describe('parseJsonBody', () => {
  it('校验失败时顶层 message 就是字段级提示（不再是"请求参数有误"黑盒）', async () => {
    const err = await parseJsonBody(
      jsonReq({ email: '1111', password: '12345678' }),
      registerSchema,
    ).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({
      status: 400,
      code: 'param_invalid',
      message: '邮箱格式不正确',
      details: { fields: [{ path: 'email', message: '邮箱格式不正确' }] },
    });
  });

  it('多字段出错时 details.fields 全量保留，顶层取第一条', async () => {
    const err = await parseJsonBody(
      jsonReq({ email: '1111', password: '123' }),
      registerSchema,
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({
      message: '邮箱格式不正确',
      details: {
        fields: [
          { path: 'email', message: '邮箱格式不正确' },
          { path: 'password', message: '密码至少 8 位' },
        ],
      },
    });
  });

  it('合法请求体通过并做 trim / 小写归一', async () => {
    const body = await parseJsonBody(
      jsonReq({ email: '  User@Example.COM ', password: '12345678', name: ' 1 ' }),
      registerSchema,
    );
    expect(body).toEqual({ email: 'user@example.com', password: '12345678', name: '1' });
  });

  it('非法 JSON 报 invalid_json', async () => {
    const err = await parseJsonBody(jsonReq('{oops'), registerSchema).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 400, code: 'invalid_json' });
  });
});

describe('fieldErrorsOf', () => {
  it('details.fields → 字段错误映射', () => {
    expect(
      fieldErrorsOf({ fields: [{ path: 'email', message: '邮箱格式不正确' }] }),
    ).toEqual({ email: '邮箱格式不正确' });
  });

  it('同字段保留第一条，脏数据忽略', () => {
    expect(
      fieldErrorsOf({
        fields: [
          { path: 'email', message: '第一条' },
          { path: 'email', message: '第二条' },
          { path: 42, message: '路径不是字符串' },
          'garbage',
          { path: 'password' },
        ],
      }),
    ).toEqual({ email: '第一条' });
  });

  it('details 缺失 / 形状不对时返回空映射', () => {
    expect(fieldErrorsOf(undefined)).toEqual({});
    expect(fieldErrorsOf(null)).toEqual({});
    expect(fieldErrorsOf({ fields: 'nope' })).toEqual({});
  });
});

describe('问答偏好', () => {
  it('updateMeSchema 只带 prefs 也算有更新，非法 mode 被拒', async () => {
    const ok = await parseJsonBody(
      jsonReq({ prefs: { mode: 'pi', topK: 8 } }),
      updateMeSchema,
    );
    expect(ok.prefs).toEqual({ mode: 'pi', topK: 8 });

    const err = await parseJsonBody(
      jsonReq({ prefs: { mode: 'gpt' } }),
      updateMeSchema,
    ).catch((e: unknown) => e);
    expect(err).toMatchObject({ message: '引擎必须是 auto/rag/agentic/pi' });
  });

  it('normalizePrefs 收敛脏数据为合法偏好', () => {
    expect(normalizePrefs(null)).toEqual(DEFAULT_PREFS);
    expect(normalizePrefs({ mode: 'pi', topK: 8 })).toEqual({ mode: 'pi', topK: 8 });
    expect(normalizePrefs({ mode: 'nope', topK: 999 })).toEqual(DEFAULT_PREFS);
    expect(normalizePrefs({ topK: 3 })).toEqual({ mode: 'auto', topK: 3 });
  });
});
