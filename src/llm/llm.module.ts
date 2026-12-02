import { Inject, Logger, Module, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EmbeddingService } from './embedding.service';
import {
  ChatMessage,
  ChatStreamOptions,
  LLMProvider,
} from './llm-provider.interface';
import { EMBEDDING_PROVIDER, LLM_PROVIDER } from './llm.tokens';
import { MockEmbeddingProvider } from './providers/mock-embedding.provider';
import { MockLLMProvider } from './providers/mock-llm.provider';
import { OpenAIEmbeddingProvider } from './providers/openai-embedding.provider';
import { OpenAILLMProvider } from './providers/openai-llm.provider';

@Module({
  providers: [
    {
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): LLMProvider => {
        const explicit = config.get<string>('LLM_PROVIDER');
        const apiKey = config.get<string>('OPENAI_API_KEY');
        if (explicit === 'mock') {
          return new MockLLMProvider();
        }
        if (explicit === 'openai' && !apiKey) {
          throw new Error('LLM_PROVIDER=openai 但未配置 OPENAI_API_KEY');
        }
        if (apiKey) {
          return new OpenAILLMProvider({
            apiKey,
            baseUrl: config.get<string>('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1',
            model: config.get<string>('LLM_MODEL') ?? 'gpt-4o-mini',
          });
        }
        return new MockLLMProvider();
      },
    },
    {
      provide: EMBEDDING_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const explicit = config.get<string>('LLM_PROVIDER');
        // EMBEDDING_PROVIDER 可独立选型：部分平台 Key 只授权对话模型，
        // 向量接口不可用时设 EMBEDDING_PROVIDER=mock（真实对话 + mock 向量混跑）
        const embeddingChoice = config.get<string>('EMBEDDING_PROVIDER');
        const apiKey = config.get<string>('OPENAI_API_KEY');
        const dimensions = Number(config.get('EMBEDDING_DIM') ?? 1536);
        if (embeddingChoice === 'openai') {
          if (!apiKey) {
            throw new Error('EMBEDDING_PROVIDER=openai 但未配置 OPENAI_API_KEY');
          }
          return new OpenAIEmbeddingProvider({
            apiKey,
            baseUrl: config.get<string>('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1',
            model: config.get<string>('EMBEDDING_MODEL') ?? 'text-embedding-3-small',
            dimensions,
          });
        }
        if (embeddingChoice === 'mock' || explicit === 'mock' || !apiKey) {
          return new MockEmbeddingProvider(dimensions);
        }
        return new OpenAIEmbeddingProvider({
          apiKey,
          baseUrl: config.get<string>('OPENAI_BASE_URL') ?? 'https://api.openai.com/v1',
          model: config.get<string>('EMBEDDING_MODEL') ?? 'text-embedding-3-small',
          dimensions,
        });
      },
    },
    EmbeddingService,
  ],
  exports: [LLM_PROVIDER, EMBEDDING_PROVIDER, EmbeddingService],
})
export class LlmModule implements OnModuleInit {
  private readonly logger = new Logger(LlmModule.name);

  constructor(@Inject(LLM_PROVIDER) private readonly llm: LLMProvider) {}

  onModuleInit() {
    this.logger.log(`LLM provider: ${this.llm.name}`);
  }
}
