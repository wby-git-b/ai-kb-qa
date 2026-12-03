-- HNSW cosine index for fast top-k retrieval.
-- Not expressible in schema.prisma (Unsupported vector column), so it lives here;
-- IF NOT EXISTS keeps re-running safe.
CREATE INDEX IF NOT EXISTS "Chunk_embedding_hnsw_idx"
  ON "Chunk" USING hnsw (embedding vector_cosine_ops);