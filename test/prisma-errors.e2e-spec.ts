import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, loginAs } from './utils/factories';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Prisma errors -> HTTP', () => {
  let app: INestApplication;
  let adminToken: string;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetState(app);
    const admin = await createUser(app, { role: Role.ADMIN });
    adminToken = (await loginAs(app, admin.email)).accessToken;
  });

  it('P2002: переименование категории в занятое имя -> 409', async () => {
    const prisma = app.get(PrismaService);
    const [first, second] = await Promise.all([
      prisma.category.create({ data: { name: 'Супы', slug: 'supy' } }),
      prisma.category.create({ data: { name: 'Салаты', slug: 'salaty' } }),
    ]);

    const res = await request(app.getHttpServer())
      .patch(`/categories/${second.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: first.name })
      .expect(409);

    expect(res.body.code).toBe('P2002');
    expect(res.body.message).toBeDefined();
  });

  it('REC-06: рецепт с несуществующей категорией -> 400 с описанием', async () => {
    const chef = await createUser(app, { role: Role.CHEF });
    const token = (await loginAs(app, chef.email)).accessToken;
    const missingId = randomUUID();

    const res = await request(app.getHttpServer())
      .post('/recipes')
      .set('Authorization', `Bearer ${token}`)
      .send({
        title: 'Тестовый рецепт',
        cookTime: 10,
        categoryIds: [missingId],
        ingredients: [{ name: 'Соль', amount: 1, unit: 'щепотка' }],
        steps: [{ stepNumber: 1, instruction: 'Посолить по вкусу' }],
      })
      .expect(400);

    expect(res.body.message).toContain(missingId);
    expect(res.body.code).toBeUndefined();
  });

  it('существующие HttpException не перехвачены фильтром', async () => {
    const res = await request(app.getHttpServer())
      .get(`/categories/${randomUUID()}`)
      .expect(404);

    expect(res.body.code).toBeUndefined();
    expect(res.body.message).toContain('не найдена');
  });
});
