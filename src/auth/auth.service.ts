import {
  ConflictException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { User } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { LoginDto, RegisterDto } from './dto/auth.dto';

// 一次签发的令牌对：短期 access token 用于接口鉴权，长期 refresh token 用于续期
export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

// 认证接口的统一返回体：令牌对 + 去掉密码哈希的用户信息
export interface AuthResult extends TokenPair {
  user: Omit<User, 'passwordHash'>;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthResult> {
    // 先查重：邮箱唯一，已占用则返回 409
    const exists = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    if (exists) {
      throw new ConflictException('该邮箱已注册');
    }
    // 只存 bcrypt 哈希（cost=10），绝不落明文密码
    const user = await this.prisma.user.create({
      data: {
        email: dto.email,
        passwordHash: await bcrypt.hash(dto.password, 10),
        name: dto.name,
      },
    });
    const tokens = await this.issueTokens(user);
    return { ...tokens, user: this.sanitize(user) };
  }

  async login(dto: LoginDto): Promise<AuthResult> {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email },
    });
    // 用户不存在与密码错误返回同一提示，避免泄露账号是否存在
    if (!user || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('邮箱或密码错误');
    }
    const tokens = await this.issueTokens(user);
    return { ...tokens, user: this.sanitize(user) };
  }

  /** refresh token 轮换：旧 token 作废，签发新的一对 token */
  async refresh(refreshToken: string): Promise<AuthResult> {
    // 库里只存 sha256 摘要，按摘要反查记录，避免明文 token 泄露
    const tokenHash = this.sha256(refreshToken);
    const record = await this.prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!record) {
      throw new UnauthorizedException('refresh token 无效');
    }
    // 重放检测：已作废的 refresh token 再次出现，视为泄露，吊销该用户全部会话
    if (record.revokedAt) {
      await this.prisma.refreshToken.updateMany({
        where: { userId: record.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('refresh token 已作废');
    }
    if (record.expiresAt < new Date()) {
      throw new UnauthorizedException('refresh token 已过期');
    }

    // 轮换：旧 token 立即作废，保证一个 refresh token 只能用一次
    await this.prisma.refreshToken.update({
      where: { id: record.id },
      data: { revokedAt: new Date() },
    });
    const tokens = await this.issueTokens(record.user);
    return { ...tokens, user: this.sanitize(record.user) };
  }

  async logout(refreshToken: string): Promise<{ success: boolean }> {
    // 服务端吊销该 refresh token；updateMany 保证重复登出也不报错
    await this.prisma.refreshToken.updateMany({
      where: { tokenHash: this.sha256(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
    return { success: true };
  }

  async me(userId: string): Promise<Omit<User, 'passwordHash'>> {
    // 用 JWT 里的 userId 查当前用户，顺带兜底用户已被删除的情况
    const user = await this.prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      throw new UnauthorizedException('用户不存在');
    }
    return this.sanitize(user);
  }

  private async issueTokens(user: User): Promise<TokenPair> {
    // access token：JWT 里放 sub(userId) 和 email，由 JwtModule 的密钥/有效期签发
    const accessToken = await this.jwt.signAsync({
      sub: user.id,
      email: user.email,
    });

    // refresh token：48 字节随机串（不可预测），库里只存其 sha256 摘要
    const refreshToken = randomBytes(48).toString('base64url');
    const ttlDays = Number(this.config.get('JWT_REFRESH_TTL_DAYS') ?? 7);
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: this.sha256(refreshToken),
        userId: user.id,
        expiresAt: new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000),
      },
    });

    return { accessToken, refreshToken };
  }

  // 统一摘要算法：refresh token 在库中只以该哈希形式存在
  private sha256(value: string): string {
    return createHash('sha256').update(value).digest('hex');
  }

  // 去掉 passwordHash 后再对外返回，防止敏感字段泄露
  private sanitize(user: User): Omit<User, 'passwordHash'> {
    const { passwordHash: _passwordHash, ...rest } = user;
    return rest;
  }
}
