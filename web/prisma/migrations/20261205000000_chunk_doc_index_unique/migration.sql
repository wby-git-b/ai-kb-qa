-- 同一文档的分块序号唯一：并发入库/重试的兜底，防止重复分块
-- （替代原 "Chunk_documentId_idx" 单列索引：复合唯一已覆盖其前缀查询）
DROP INDEX IF EXISTS "Chunk_documentId_idx";
CREATE UNIQUE INDEX "Chunk_documentId_chunkIndex_key" ON "Chunk"("documentId", "chunkIndex");
