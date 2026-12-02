-- chunk 向量列的 HNSW 余弦索引（小数据量下由应用启动时幂等兜底，这里固化进迁移）
CREATE INDEX IF NOT EXISTS "Chunk_embedding_hnsw_idx"
  ON "Chunk" USING hnsw (embedding vector_cosine_ops);
