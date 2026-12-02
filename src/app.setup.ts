import { INestApplication, Logger, ValidationPipe } from '@nestjs/common';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';

/**
 * 全局装配（main.ts 与 e2e 共用，保证测试与生产行为一致）：
 * 路由前缀 /api（/health 除外）+ 参数校验 + 统一异常 + 请求日志 + CORS
 */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('api', { exclude: ['health'] });
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());
  app.enableCors();
}

export function logBootstrapUrl(port: number): void {
  new Logger('Bootstrap').log(
    `AI 知识库问答服务已启动: http://localhost:${port}  (health: /health)`,
  );
}
