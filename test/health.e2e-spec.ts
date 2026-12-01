import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { PrismaService } from '../src/prisma/prisma.service';
import { Logger } from '@nestjs/common';

describe('Health endpoints', () => {
  let app: INestApplication;

  beforeAll(async () => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });

  it('GET /health → 200 и все индикаторы up', async () => {
    const res = await request(app.getHttpServer()).get('/health').expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.details.postgres.status).toBe('up');
    expect(res.body.details.redis.status).toBe('up');
    expect(res.body.details.s3.status).toBe('up');
    expect(res.body.details.memory.status).toBe('up');
  });

  it('GET /health/live → 200 (liveness)', async () => {
    const res = await request(app.getHttpServer())
      .get('/health/live')
      .expect(200);

    expect(res.body.status).toBe('ok');
    expect(res.body.details).toHaveProperty('postgres');
    expect(res.body.details).toHaveProperty('memory');
  });

  it('error.message с хостами не утекает в ответ при сбое', async () => {
    const prisma = app.get(PrismaService);
    const spy = jest
      .spyOn(prisma, '$queryRaw')
      .mockRejectedValueOnce(new Error('connection refused 127.0.0.1:5434'));

    const res = await request(app.getHttpServer()).get('/health').expect(503);

    const bodyStr = JSON.stringify(res.body);
    expect(bodyStr).not.toContain('127.0.0.1');
    expect(bodyStr).not.toContain('5434');
    expect(bodyStr).toContain('Database unavailable');

    spy.mockRestore();
  });

  it('throttler не блокирует /health при множественных запросах', async () => {
    for (let i = 0; i < 20; i++) {
      await request(app.getHttpServer()).get('/health').expect(200);
    }
  });
});
