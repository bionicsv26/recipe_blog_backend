import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, createRecipe, loginAs } from './utils/factories';

describe('Осмысленные 409', () => {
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

  it('FAV-01: параллельное добавление в избранное даёт один успех и внятный 409', async () => {
    const chef = await createUser(app, { role: Role.CHEF });
    const reader = await createUser(app);
    const recipe = await createRecipe(app, { authorId: chef.id });
    const token = (await loginAs(app, reader.email)).accessToken;

    const add = () =>
      request(app.getHttpServer())
        .post(`/favorites/${recipe.id}`)
        .set('Authorization', `Bearer ${token}`);

    const results = await Promise.all([add(), add()]);
    const ok = results.filter((r) => r.status < 300);
    const conflict = results.find((r) => r.status === 409);

    expect(ok).toHaveLength(1);
    expect(conflict).toBeDefined();
    expect(JSON.stringify(conflict!.body)).toContain('избранном');
  });

  it('CAT-06: переименование в занятый slug даёт внятный 409', async () => {
    const admin = await createUser(app, { role: Role.ADMIN });
    const token = (await loginAs(app, admin.email)).accessToken;
    const http = () => request(app.getHttpServer());

    const first = await http()
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Первая категория' })
      .expect(201);

    await http()
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Вторая категория' })
      .expect(201);

    const res = await http()
      .patch(`/categories/${first.body.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Вторая категория' });

    expect(res.status).toBe(409);
    expect(JSON.stringify(res.body)).toContain('Категория');
  });

  it('CMN-05: конфликт из pre-check тоже несёт code', async () => {
    const admin = await createUser(app, { role: Role.ADMIN });
    const token = (await loginAs(app, admin.email)).accessToken;
    const http = () => request(app.getHttpServer());

    await http()
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Дубликат' })
      .expect(201);

    const res = await http()
      .post('/categories')
      .set('Authorization', `Bearer ${token}`)
      .send({ name: 'Дубликат' })
      .expect(409);

    expect(res.body.code).toBe('P2002');
    expect(res.body.statusCode).toBe(409);
    expect(res.body.message).toBeDefined();
  });
});
