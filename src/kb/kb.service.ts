import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CreateKbDto, UpdateKbDto } from './dto/kb.dto';

@Injectable()
export class KbService {
  constructor(private readonly prisma: PrismaService) {}

  create(userId: string, dto: CreateKbDto) {
    return this.prisma.knowledgeBase.create({
      data: { name: dto.name, description: dto.description, ownerId: userId },
    });
  }

  list(userId: string) {
    return this.prisma.knowledgeBase.findMany({
      where: { ownerId: userId },
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { documents: true } } },
    });
  }

  async get(userId: string, id: string) {
    const kb = await this.prisma.knowledgeBase.findFirst({
      where: { id, ownerId: userId },
      include: { _count: { select: { documents: true } } },
    });
    if (!kb) {
      throw new NotFoundException('知识库不存在');
    }
    return kb;
  }

  async update(userId: string, id: string, dto: UpdateKbDto) {
    await this.get(userId, id);
    return this.prisma.knowledgeBase.update({
      where: { id },
      data: { name: dto.name, description: dto.description },
    });
  }

  async remove(userId: string, id: string) {
    await this.get(userId, id);
    await this.prisma.knowledgeBase.delete({ where: { id } });
    return { success: true };
  }
}
