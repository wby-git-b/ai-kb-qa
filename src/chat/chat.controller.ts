import {
  Body,
  Controller,
  Delete,
  Get,
  Logger,
  Param,
  Post,
  Res,
} from '@nestjs/common';
import { Response } from 'express';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { RateLimit } from '../common/decorators/rate-limit.decorator';
import { formatSseEvent } from '../common/utils/sse.util';
import { ChatService } from './chat.service';
import { AskDto, CreateConversationDto } from './dto/chat.dto';

@Controller('conversations')
export class ChatController {
  private readonly logger = new Logger(ChatController.name);

  constructor(private readonly chat: ChatService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body() dto: CreateConversationDto) {
    return this.chat.create(user.userId, dto);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.chat.list(user.userId);
  }

  @Get(':id')
  getOne(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chat.getOne(user.userId, id);
  }

  @Delete(':id')
  remove(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.chat.remove(user.userId, id);
  }

  /**
   * SSE 流式问答。鉴权走标准 Bearer header（客户端用 fetch + ReadableStream 读流，
   * EventSource 无法带 header，故不用 query token 防泄漏）。
   * 事件协议：meta / token / done / error，data 均为单行 JSON。
   */
  @Post(':id/ask')
  @RateLimit(10, 60)
  async ask(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Body() dto: AskDto,
    @Res() res: Response,
  ) {
    // 先校验会话归属：失败走全局异常过滤器返回 JSON 404，而不是错误的 SSE 流
    await this.chat.getOne(user.userId, id);

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    // 客户端断开 → 中止上游 LLM 生成（服务侧保存部分内容的逻辑在 ChatService.ask 内）
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    try {
      for await (const event of this.chat.ask(
        user.userId,
        id,
        dto,
        abort.signal,
      )) {
        res.write(formatSseEvent(event.type, event.data));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : '问答失败';
      this.logger.warn(`SSE 流异常: ${message}`);
      res.write(formatSseEvent('error', { message }));
    } finally {
      res.end();
    }
  }
}
