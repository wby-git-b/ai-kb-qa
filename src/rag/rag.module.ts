import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { RetrieverService } from './retriever.service';

@Module({
  imports: [LlmModule],
  providers: [RetrieverService],
  exports: [RetrieverService],
})
export class RagModule {}
