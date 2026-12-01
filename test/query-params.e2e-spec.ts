import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, createRecipe, loginAs } from './utils/factories';

describe('Query-параметры', () => {
  let app: INestApplication;
  let token: string;
  let recipeId: string;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(async () => {
    await app.close();
  });
  beforeEach(async () => {
    await resetState(app);
    const chef = await createUser(app, { role: Role.CHEF });
    const recipe = await createRecipe(app, { authorId: chef.id });
    recipeId = recipe.id;
    token = (await loginAs(app, chef.email)).accessToken;
  });

  const http = () => request(app.getHttpServer());

  it('пустый page трактуется как отсутствующий', async () => {
    await http().get('/recipes?page=').expect(200);
    await http()
      .get('/favorites?page=')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);
    await http().get(`/recipes/${recipeId}/reviews?page=`).expect(200);
  });

  it('page глубже 1000 отклоняется', async () => {
    await http().get('/recipes?page=1001').expect(400);
  });

  it('нечисловой limit отклоняется, а не падает в 500', async () => {
    await http().get('/recipes?limit=abc').expect(400);
    await http().get('/tags?limit=abc').expect(400);
  });

  it('limit выше предела отклоняется', async () => {
    await http().get('/recipes?limit=999').expect(400);
  });

  it('REC-26: underscore в поиске не работает как wildcard', async () => {
    const chef = await createUser(app, { role: Role.CHEF });
    await createRecipe(app, { authorId: chef.id, title: 'Соль_перец' });
    await createRecipe(app, { authorId: chef.id, title: 'СольXперец' });

    const res = await http()
      .get('/recipes')
      .query({ search: 'Соль_перец' })
      .expect(200);

    expect(res.body.items).toHaveLength(1);
    expect(res.body.items[0].title).toBe('Соль_перец');
  });
});
