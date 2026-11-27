import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, createRecipe } from './utils/factories';
import { RecipesViewService } from '../src/recipes/recipes-view.service';
import { RedisService } from '../src/redis/redis.service';
import { PrismaService } from '../src/prisma/prisma.service';

const HASH = 'recipe:views:pending';

describe('VIEW-01 · синхронизация просмотров', () => {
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

  it('удалённый рецепт не блокирует синхронизацию остальных', async () => {
    const chef = await createUser(app, { role: Role.CHEF });
    const recipe = await createRecipe(app, { authorId: chef.id });
    const redis = app.get(RedisService).client;

    await redis.hincrby(HASH, recipe.id, 3);
    await redis.hincrby(HASH, randomUUID(), 7); // рецепт не существует

    await app.get(RecipesViewService).syncViewsToDatabase();

    const updated = await app.get(PrismaService).recipe.findUnique({
      where: { id: recipe.id },
    });

    expect(updated!.viewsCount).toBe(3);
    expect(await redis.hgetall(HASH)).toEqual({});
  });
});
