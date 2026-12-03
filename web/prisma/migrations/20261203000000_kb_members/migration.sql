-- 知识库成员共享（owner 之外的协作权限）
CREATE TYPE "KbRole" AS ENUM ('viewer', 'editor');

CREATE TABLE "KbMember" (
    "id" TEXT NOT NULL,
    "knowledgeBaseId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "role" "KbRole" NOT NULL DEFAULT 'viewer',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KbMember_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KbMember_userId_idx" ON "KbMember"("userId");

CREATE UNIQUE INDEX "KbMember_knowledgeBaseId_userId_key" ON "KbMember"("knowledgeBaseId", "userId");

ALTER TABLE "KbMember" ADD CONSTRAINT "KbMember_knowledgeBaseId_fkey" FOREIGN KEY ("knowledgeBaseId") REFERENCES "KnowledgeBase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KbMember" ADD CONSTRAINT "KbMember_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
