import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { MailService } from '../src/mail/mail.service';

describe('Сбой SMTP не ломает auth-операции', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
    jest.restoreAllMocks();
  });
  beforeEach(async () => {
    await resetState(app);
    jest.restoreAllMocks();
  });

  const http = () => request(app.getHttpServer());

  it('AUTH-37: регистрация успешна при недоступном SMTP', async () => {
    jest
      .spyOn(app.get(MailService), 'sendWelcomeEmail')
      .mockRejectedValue(new Error('SMTP down'));

    const res = await http().post('/auth/register').send({
      email: 'smtp@example.com',
      password: 'Passw0rd!',
      username: 'smtp_user',
    });

    expect(res.status).toBe(201);
    expect(res.body.accessToken).toBeDefined();
  });

  it('AUTH-38: forgot-password не раскрывает существование email при сбое SMTP', async () => {
    await http().post('/auth/register').send({
      email: 'exists@example.com',
      password: 'Passw0rd!',
      username: 'exists_user',
    });

    jest
      .spyOn(app.get(MailService), 'sendPasswordResetEmail')
      .mockRejectedValue(new Error('SMTP down'));

    const existing = await http()
      .post('/auth/forgot-password')
      .send({ email: 'exists@example.com' });

    const missing = await http()
      .post('/auth/forgot-password')
      .send({ email: 'nobody@example.com' });

    expect(existing.status).toBe(missing.status);
    expect(existing.body).toEqual(missing.body);
  });
});
