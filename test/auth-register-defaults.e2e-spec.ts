import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { PrismaService } from '../src/prisma/prisma.service';

describe('AUTH-10 · поля профиля при регистрации', () => {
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

  it('firstName и lastName сохраняются и обрезаются по краям', async () => {
    const res = await request(app.getHttpServer())
      .post('/auth/register')
      .send({
        email: 'names@example.com',
        password: 'Passw0rd!',
        username: 'names_user',
        firstName: '  Иван  ',
        lastName: '  Петров  ',
      })
      .expect(201);

    expect(res.body.accessToken).toBeDefined();

    const profile = await app.get(PrismaService).profile.findUnique({
      where: { username: 'names_user' },
      select: { firstName: true, lastName: true },
    });

    expect(profile?.firstName).toBe('Иван');
    expect(profile?.lastName).toBe('Петров');
  });
});
