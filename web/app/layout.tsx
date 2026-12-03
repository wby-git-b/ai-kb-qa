import type { Metadata } from 'next';
import { getSessionUser } from '@/lib/auth';
import { prisma } from '@/lib/db';
import TopBar from '@/components/top-bar';
import { ToastProvider } from '@/components/toast';
import { ConfirmProvider } from '@/components/confirm';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI 知识库问答',
  description: '个人知识库 RAG 问答：上传文档 → 向量化 → 流式问答 + 引用溯源',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getSessionUser();
  // 顶栏展示昵称（缺省回退邮箱）；单条主键查询，量级可控
  const user = session
    ? await prisma.user.findUnique({
        where: { id: session.userId },
        select: { email: true, name: true },
      })
    : null;
  return (
    <html lang="zh-CN">
      <body>
        <ToastProvider>
          <ConfirmProvider>
            <TopBar email={user?.email ?? null} name={user?.name ?? null} />
            {children}
          </ConfirmProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
