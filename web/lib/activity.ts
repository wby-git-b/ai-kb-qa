import type { ActivityKind } from '@prisma/client';
import { prisma } from '@/lib/db';

/**
 * 记录知识库动态（追加写审计）。await 保证测试可断言；
 * 写失败只吞不抛——审计是旁路，绝不能把上传/邀请等主操作带崩。
 */
export async function logActivity(params: {
  knowledgeBaseId: string;
  actorId: string;
  kind: ActivityKind;
  target?: string | null;
  detail?: string | null;
}): Promise<void> {
  try {
    await prisma.activity.create({
      data: {
        knowledgeBaseId: params.knowledgeBaseId,
        actorId: params.actorId,
        kind: params.kind,
        target: params.target ?? null,
        detail: params.detail ?? null,
      },
    });
  } catch {
    // 审计写失败静默：主操作已成功，不回滚、不误导用户
  }
}
