import type { Metadata } from 'next';
import { getSessionUser } from '@/lib/auth';
import TopBar from '@/components/top-bar';
import { ToastProvider } from '@/components/toast';
import { ConfirmProvider } from '@/components/confirm';
import './globals.css';

export const metadata: Metadata = {
  title: 'AI 知识库问答',
  description: '个人知识库 RAG 问答：上传文档 → 向量化 → 流式问答 + 引用溯源',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  return (
    <html lang="zh-CN">
      <body>
        <ToastProvider>
          <ConfirmProvider>
            <TopBar email={user?.email ?? null} />
            {children}
          </ConfirmProvider>
        </ToastProvider>
      </body>
    </html>
  );
}
