import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';

describe('AUTH-02 · смена пароля отзывает сессии', () => {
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

  const cookiesOf = (res: request.Response): string[] =>
    (res.headers['set-cookie'] as unknown as string[]) ?? [];

  const cookieOf = (res: request.Response) =>
    cookiesOf(res).find((c) => c.startsWith('refreshToken='))!;

  it('refresh-токен, выданный до смены пароля, становится невалидным', async () => {
    const http = () => request(app.getHttpServer());

    await http().post('/auth/register').send({
      email: 'change@example.com',
      password: 'Passw0rd!',
      username: 'change_user',
    });

    // Сессия, выданная ДО смены пароля
    const before = await http()
      .post('/auth/login')
      .send({ email: 'change@example.com', password: 'Passw0rd!' });

    const beforeCookie = cookieOf(before);
    const beforeAccess = before.body.accessToken as string;

    await http()
      .post('/auth/change-password')
      .set('Authorization', `Bearer ${beforeAccess}`)
      .send({
        currentPassword: 'Passw0rd!',
        newPassword: 'NewPassw0rd!',
      })
      .expect(200);

    // Старая сессия должна быть отозвана
    const refreshBefore = await http()
      .post('/auth/refresh')
      .set('Cookie', beforeCookie);

    expect(refreshBefore.status).toBeGreaterThanOrEqual(400);
    expect(refreshBefore.body.accessToken).toBeUndefined();

    // Сессия, выданная ПОСЛЕ смены пароля, должна работать
    const after = await http()
      .post('/auth/login')
      .send({ email: 'change@example.com', password: 'NewPassw0rd!' });

    const refreshAfter = await http()
      .post('/auth/refresh')
      .set('Cookie', cookieOf(after))
      .expect(200);

    expect(refreshAfter.body.accessToken).toBeDefined();
  });
});
