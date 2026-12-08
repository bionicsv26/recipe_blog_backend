import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, loginAs } from './utils/factories';

describe('CAT-03 / TAG-04 · slug не меняется при переименовании', () => {
  let app: INestApplication;
  let token: string;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetState(app);
    const admin = await createUser(app, { role: Role.ADMIN });
    token = (await loginAs(app, admin.email)).accessToken;
  });

  const http = () => request(app.getHttpServer());

  it('категория сохраняет slug и остаётся доступной по нему', async () => {
    const created = await http()
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Десерты' })
      .expect(201);

    const slug = created.body.slug as string;
    expect(slug).toBeTruthy();

    const renamed = await http()
      .patch(`/categories/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Сладкое' })
      .expect(200);

    expect(renamed.body.slug).toBe(slug);
    expect(renamed.body.name).toBe('Сладкое');

    const bySlug = await http().get(`/categories/${slug}`).expect(200);
    expect(bySlug.body.name).toBe('Сладкое');
  });

  it('тег сохраняет slug при переименовании', async () => {
    const created = await http()
      .post('/tags')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Быстрый ужин' })
      .expect(201);

    const slug = created.body.slug as string;

    const renamed = await http()
      .patch(`/tags/${created.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Ужин за 20 минут' })
      .expect(200);

    expect(renamed.body.slug).toBe(slug);
    expect(renamed.body.name).toBe('Ужин за 20 минут');
  });
});
