import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';

describe('AUTH-03 · ротация refresh', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetState(app);
  });

  const loginWithCookie = async () => {
    const http = () => request(app.getHttpServer());
    await http().post('/auth/register').send({
      email: 'rotate@example.com',
      password: 'Passw0rd!',
      username: 'rotate_user',
    });
    const res = await http()
      .post('/auth/login')
      .send({ email: 'rotate@example.com', password: 'Passw0rd!' });

    const cookie = (res.headers['set-cookie'] as unknown as string[]).find(
      (c) => c.startsWith('refreshToken='),
    )!;
    return cookie;
  };

  it('один refresh-токен нельзя использовать дважды параллельно', async () => {
    const cookie = await loginWithCookie();
    const http = () => request(app.getHttpServer());

    const results = await Promise.all([
      http().post('/auth/refresh').set('Cookie', cookie),
      http().post('/auth/refresh').set('Cookie', cookie),
      http().post('/auth/refresh').set('Cookie', cookie),
    ]);

    const succeeded = results.filter((r) => r.status === 200);
    expect(succeeded).toHaveLength(1);
    expect(
      results.filter((r) => r.status !== 200).every((r) => r.status === 401),
    ).toBe(true);
  });

  it('повторное использование после ротации даёт 401', async () => {
    const cookie = await loginWithCookie();
    const http = () => request(app.getHttpServer());

    await http().post('/auth/refresh').set('Cookie', cookie).expect(200);
    await http().post('/auth/refresh').set('Cookie', cookie).expect(401);
  });
});
