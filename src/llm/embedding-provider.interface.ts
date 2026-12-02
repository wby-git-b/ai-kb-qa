/**
 * Embedding 抽象：批量文本转向量。
 * 输出维度必须与 schema 中 vector(1536) 一致（EMBEDDING_DIM=1536）。
 * 实现：MockEmbeddingProvider（确定性伪向量）/ OpenAIEmbeddingProvider。
 */
export interface EmbeddingProvider {
  readonly name: string;
  readonly dimensions: number;
  embed(texts: string[]): Promise<number[][]>;
}
