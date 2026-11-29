import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';

describe('Бутстрап: CORS и заголовки', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });

  it('разрешённый origin получает ACAO и credentials', async () => {
    const res = await request(app.getHttpServer())
      .get('/categories')
      .set('Origin', 'http://localhost:5173')
      .expect(200);

    expect(res.headers['access-control-allow-origin']).toBe(
      'http://localhost:5173',
    );
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });

  it('посторонний origin не получает ACAO', async () => {
    const res = await request(app.getHttpServer())
      .get('/categories')
      .set('Origin', 'https://evil.example')
      .expect(200);

    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('helmet выставляет защитные заголовки', async () => {
    const res = await request(app.getHttpServer())
      .get('/categories')
      .expect(200);

    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-frame-options']).toBeDefined();
  });

  it('trust proxy по умолчанию выключен', () => {
    const expressApp = app.getHttpAdapter().getInstance();
    expect(expressApp.get('trust proxy')).toBe(0);
  });
});
