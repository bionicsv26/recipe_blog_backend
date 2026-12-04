import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { RedisService } from '../src/redis/redis.service';

const cookiesOf = (res: request.Response): string[] =>
  (res.headers['set-cookie'] as unknown as string[]) ?? [];

describe('REDIS-01 · инвалидация сессий', () => {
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

  const login = () =>
    request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'sessions@example.com', password: 'Passw0rd!' });

  it('logout-all отзывает все сессии и не использует KEYS', async () => {
    const http = () => request(app.getHttpServer());
    await http().post('/auth/register').send({
      email: 'sessions@example.com',
      password: 'Passw0rd!',
      username: 'sessions_user',
    });

    const first = await login();
    const second = await login();

    const cookieOf = (res: request.Response) =>
      cookiesOf(res).find((c) => c.startsWith('refreshToken='))!;

    const keysSpy = jest.spyOn(app.get(RedisService).client, 'keys');

    await http()
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${first.body.accessToken}`)
      .set('Cookie', cookieOf(first))
      .expect(200);

    expect(keysSpy).not.toHaveBeenCalled();
    keysSpy.mockRestore();

    for (const res of [first, second]) {
      const refresh = await http()
        .post('/auth/refresh')
        .set('Cookie', cookieOf(res));
      expect(refresh.status).toBeGreaterThanOrEqual(400);
      expect(refresh.body.accessToken).toBeUndefined();
    }
  });
});
