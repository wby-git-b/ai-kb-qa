import { Module } from '@nestjs/common';
import { LlmModule } from '../llm/llm.module';
import { DocumentsController } from './documents.controller';
import { DocumentsService } from './documents.service';
import { IngestionService } from './ingestion.service';
import { KbController } from './kb.controller';
import { KbService } from './kb.service';

@Module({
  imports: [LlmModule],
  controllers: [KbController, DocumentsController],
  providers: [KbService, DocumentsService, IngestionService],
  exports: [DocumentsService],
})
export class KbModule {}
