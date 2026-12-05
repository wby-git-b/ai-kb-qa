export type {
  ChunkBlock,
  ChatTurn,
  RetrievedChunk,
  SourceRef,
} from './types';

export {
  chunkText,
  DEFAULT_CHUNK_OVERLAP,
  DEFAULT_CHUNK_SIZE,
} from './chunker';

export {
  buildChatMessages,
  MAX_CONTEXT_CHARS,
  MAX_HISTORY_MESSAGES,
  SYSTEM_PROMPT,
  type BuiltPrompt,
  type PromptMessage,
} from './prompt-builder';

export {
  buildRewriteMessages,
  heuristicStandaloneQuery,
  needsRewrite,
} from './query-rewrite';

export {
  escapeLike,
  extractSearchTerms,
  fuseRrf,
  type SearchTerm,
} from './search-terms';

export {
  AppError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  TooManyRequestsError,
  UnauthorizedError,
  toPublicError,
  type PublicError,
  type PublicErrorBody,
} from './errors';

export {
  EnvValidationError,
  parseServerEnv,
  type RawEnv,
  type ServerEnv,
} from './env';

export {
  assertSafeHttpUrl,
  BlockedUrlError,
  isBlockedAddress,
  isBlockedIPv4,
  isBlockedIPv6,
  type UrlGuardOptions,
  type UrlResolver,
} from './url-guard';

export {
  isLimited,
  RATE_RULES,
  rateLimitKey,
  secondsUntilWindowEnd,
  windowBucket,
  type RateRule,
  type RateRuleName,
} from './rate-limit';

export { cosineSimilarity, fnv1a, mockEmbed, mockEmbedOne } from './embedding';

export { SourceRefCollector, type NumberedSource } from './sources';

export {
  DEFAULT_TOOL_RESULT_MAX_CHARS,
  DEFAULT_TURN_BUDGET_CHARS,
  ToolResultBudget,
} from './tool-budget';

export { normalizeText } from './text';

export {
  citationsIn,
  DEFAULT_GROUND_THRESHOLD,
  lexicalOverlap,
  scoreFaithfulness,
  splitSentences,
  type CitedSource,
  type CitationCheck,
  type FaithfulnessResult,
} from './faithfulness';
