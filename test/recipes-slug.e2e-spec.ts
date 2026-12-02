import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, loginAs } from './utils/factories';

describe('Slug рецептов', () => {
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
    const chef = await createUser(app, { role: Role.CHEF });
    token = (await loginAs(app, chef.email)).accessToken;
  });

  const payload = (title: string) => ({
    title,
    cookTime: 10,
    ingredients: [{ name: 'Соль', amount: 1, unit: 'щепотка', order: 0 }],
    steps: [{ stepNumber: 1, instruction: 'Посолить по вкусу' }],
  });

  const post = (title: string) =>
    request(app.getHttpServer())
      .post('/recipes')
      .set('Authorization', `Bearer ${token}`)
      .send(payload(title));

  it('REC-02: смена заголовка не меняет slug', async () => {
    const created = await post('Борщ с мясом');
    expect([200, 201]).toContain(created.status);
    const { id, slug } = created.body;

    const patched = await request(app.getHttpServer())
      .patch(`/recipes/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Совершенно другое название' })
      .expect(200);

    expect(patched.body.slug).toBe(slug);
  });

  it('косметическая правка регистра не добавляет -1', async () => {
    const created = await post('Борщ с мясом');
    const { id, slug } = created.body;

    const patched = await request(app.getHttpServer())
      .patch(`/recipes/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'борщ с мясом' })
      .expect(200);

    expect(patched.body.slug).toBe(slug);
  });

  it('REC-04: одинаковые заголовки получают разные slug', async () => {
    const first = await post('Борщ');
    const second = await post('Борщ');

    expect([200, 201]).toContain(first.status);
    expect([200, 201]).toContain(second.status);
    expect(first.body.slug).not.toBe(second.body.slug);
  });

  it('REC-03: параллельные create с одним заголовком оба успешны', async () => {
    const results = await Promise.all([
      post('Одинаковый заголовок'),
      post('Одинаковый заголовок'),
      post('Одинаковый заголовок'),
    ]);

    const statuses = results.map((r) => r.status);
    expect(statuses.every((s) => s === 200 || s === 201)).toBe(true);

    const slugs = results.map((r) => r.body.slug);
    expect(new Set(slugs).size).toBe(3);
  });
});
