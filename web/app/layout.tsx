import type { Metadata } from 'next';
import { getSessionUser } from '@/lib/auth';
import TopBar from '@/components/top-bar';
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
        <TopBar email={user?.email ?? null} />
        {children}
      </body>
    </html>
  );
}
