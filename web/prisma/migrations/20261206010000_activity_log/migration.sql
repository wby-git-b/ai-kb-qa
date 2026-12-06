-- 知识库动态（追加写审计）：target/detail 冗余存名字，对象删除后历史仍可读
CREATE TYPE "ActivityKind" AS ENUM ('kb_created', 'kb_renamed', 'doc_uploaded', 'doc_replaced', 'doc_deleted', 'doc_retried', 'member_added', 'member_invited', 'member_joined', 'member_role_changed', 'member_removed', 'member_left', 'invite_revoked');

CREATE TABLE "Activity" (
    "id" TEXT NOT NULL,
    "knowledgeBaseId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "kind" "ActivityKind" NOT NULL,
    "target" TEXT,
    "detail" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Activity_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Activity_knowledgeBaseId_createdAt_idx" ON "Activity"("knowledgeBaseId", "createdAt");

ALTER TABLE "Activity" ADD CONSTRAINT "Activity_knowledgeBaseId_fkey" FOREIGN KEY ("knowledgeBaseId") REFERENCES "KnowledgeBase"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Activity" ADD CONSTRAINT "Activity_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
