import { SetMetadata } from '@nestjs/common';

/** 标记接口免登录（配合全局 JwtAuthGuard 使用） */
export const IS_PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
