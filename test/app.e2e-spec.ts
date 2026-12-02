import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { PrismaService } from '../src/prisma/prisma.service';
import { RedisService } from '../src/redis/redis.service';

/** 全 HTTP 冒烟：/health、鉴权 401、DTO 校验 400（外部依赖全部 fake） */
describe('AppController (e2e)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PrismaService)
      .useValue({
        $queryRaw: async () => [],
        $executeRawUnsafe: async () => 0,
        $disconnect: async () => undefined,
      })
      .overrideProvider(RedisService)
      .useValue({
        get: async () => null,
        set: async () => undefined,
        hit: async () => 1,
        ping: async () => true,
      })
      .compile();

    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /health → 200 ok', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);
    expect(res.body).toMatchObject({ status: 'ok', db: true, redis: true });
  });

  it('GET /api/auth/me 无 token → 401', async () => {
    const res = await request(app.getHttpServer()).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ statusCode: 401 });
  });

  it('POST /api/auth/register 非法 body → 400', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({ email: 'not-an-email', password: '1' });
    expect(res.status).toBe(400);
    expect(res.body.message).toEqual(
      expect.arrayContaining([expect.stringContaining('邮箱')]),
    );
  });

  it('POST /api/auth/register 多余字段 → 400（forbidNonWhitelisted）', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/auth/register')
      .send({
        email: 'a@b.com',
        password: '12345678',
        isAdmin: true,
      });
    expect(res.status).toBe(400);
  });
});
