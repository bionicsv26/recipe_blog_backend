import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';

describe('AUTH · валидация email и пароля', () => {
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

  const register = (body: object) =>
    request(app.getHttpServer()).post('/auth/register').send(body);

  it('AUTH-07: email нормализуется по регистру и пробелам', async () => {
    const reg = await register({
      email: '  MiXeD@Example.COM  ',
      password: 'Passw0rd!',
      username: 'mixed_user',
    });
    expect([200, 201]).toContain(reg.status);

    const login = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'mixed@example.com', password: 'Passw0rd!' });

    expect([200, 201]).toContain(login.status);
    expect(login.body.accessToken).toBeDefined();
  });

  it('AUTH-17: пароль длиннее 128 символов отклоняется', async () => {
    const res = await register({
      email: 'long@example.com',
      password: 'A1' + 'a'.repeat(130),
      username: 'long_pass',
    });

    expect(res.status).toBe(400);
  });

  it('AUTH-35: токен сброса неверного формата отклоняется', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/reset-password')
      .send({ token: 'not-a-valid-token', newPassword: 'Passw0rd!' });

    expect(res.status).toBe(400);
  });

  it('login не применяет политику пароля (401, не 400)', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/login')
      .send({ email: 'nobody@example.com', password: 'x' });

    expect(res.status).toBe(401);
  });
});
