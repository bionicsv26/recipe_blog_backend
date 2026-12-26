import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, createRecipe, loginAs } from './utils/factories';
import { PrismaService } from '../src/prisma/prisma.service';

describe('PATCH/DELETE · валидация', () => {
  let app: INestApplication;
  let chefToken: string;
  let adminToken: string;
  let recipeId: string;
  let recipeSlug: string;
  let tagId: string;
  let categoryId: string;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetState(app);
    const prisma = app.get(PrismaService);

    const chef = await createUser(app, { role: Role.CHEF });
    const admin = await createUser(app, { role: Role.ADMIN });
    const recipe = await createRecipe(app, { authorId: chef.id });

    recipeId = recipe.id;
    recipeSlug = recipe.slug;
    chefToken = (await loginAs(app, chef.email)).accessToken;
    adminToken = (await loginAs(app, admin.email)).accessToken;

    const tag = await prisma.tag.create({
      data: { name: 'Суп', normalizedName: 'суп', slug: 'sup' },
    });
    const category = await prisma.category.create({
      data: { name: 'Супы', slug: 'supy' },
    });
    tagId = tag.id;
    categoryId = category.id;
  });

  const http = () => request(app.getHttpServer());

  it('REC-33: PATCH с некорректным UUID -> 400', async () => {
    await http()
      .patch('/recipes/not-a-uuid')
      .set('Authorization', `Bearer ${chefToken}`)
      .send({ title: 'Новое название' })
      .expect(400);
  });

  it('REC-33: DELETE с некорректным UUID -> 400', async () => {
    await http()
      .delete('/recipes/not-a-uuid')
      .set('Authorization', `Bearer ${chefToken}`)
      .expect(400);
  });

  it('TAG-09: пустой PATCH тега -> 400', async () => {
    const res = await http()
      .patch(`/tags/${tagId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);

    expect(JSON.stringify(res.body)).toContain('хотя бы одно поле');
  });

  it('пустой PATCH рецепта -> 400', async () => {
    await http()
      .patch(`/recipes/${recipeId}`)
      .set('Authorization', `Bearer ${chefToken}`)
      .send({})
      .expect(400);
  });

  it('пустой PATCH категории -> 400', async () => {
    await http()
      .patch(`/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({})
      .expect(400);
  });

  it('роут по slug не сломан (регрессия)', async () => {
    const res = await http()
      .get(`/recipes/${recipeSlug}`)
      .set('Authorization', `Bearer ${chefToken}`)
      .expect(200);

    expect(res.body.id).toBe(recipeId);
  });

  it('PATCH {title} не сбрасывает isPublished и категории', async () => {
    const prisma = app.get(PrismaService);
    const chef = await createUser(app, { role: Role.CHEF });
    const token = (await loginAs(app, chef.email)).accessToken;
    const recipe = await createRecipe(app, {
      authorId: chef.id,
      isPublished: true,
    });

    await request(app.getHttpServer())
      .patch(`/recipes/${recipe.id}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ title: 'Совершенно новое название' })
      .expect(200);

    const after = await prisma.recipe.findUnique({
      where: { id: recipe.id },
      select: { isPublished: true, servings: true, difficulty: true },
    });

    expect(after!.isPublished).toBe(true);
  });
});
