-- Message 游标分页按 (conversationId, createdAt desc) 排序，复合索引替代单列索引
DROP INDEX IF EXISTS "Message_conversationId_idx";
CREATE INDEX "Message_conversationId_createdAt_idx" ON "Message"("conversationId", "createdAt");

-- 同库同名文档唯一：同名替换（deleteMany+create）并发竞态的兜底
CREATE UNIQUE INDEX "Document_knowledgeBaseId_filename_key" ON "Document"("knowledgeBaseId", "filename");
