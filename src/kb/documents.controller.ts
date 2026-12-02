import {
  Controller,
  Delete,
  Get,
  Param,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AuthUser,
  CurrentUser,
} from '../common/decorators/current-user.decorator';
import { DocumentsService } from './documents.service';

@Controller('kb/:kbId/documents')
export class DocumentsController {
  constructor(private readonly documents: DocumentsService) {}

  @Post()
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 2 * 1024 * 1024 } }))
  upload(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @UploadedFile() file: Express.Multer.File,
  ) {
    return this.documents.upload(user.userId, kbId, file);
  }

  @Get()
  list(@CurrentUser() user: AuthUser, @Param('kbId') kbId: string) {
    return this.documents.list(user.userId, kbId);
  }

  @Get(':docId')
  get(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @Param('docId') docId: string,
  ) {
    return this.documents.get(user.userId, kbId, docId);
  }

  @Delete(':docId')
  remove(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @Param('docId') docId: string,
  ) {
    return this.documents.remove(user.userId, kbId, docId);
  }

  @Get(':docId/chunks')
  listChunks(
    @CurrentUser() user: AuthUser,
    @Param('kbId') kbId: string,
    @Param('docId') docId: string,
  ) {
    return this.documents.listChunks(user.userId, kbId, docId);
  }
}
