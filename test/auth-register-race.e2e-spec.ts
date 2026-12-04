import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';

describe('AUTH-13 · гонка при регистрации', () => {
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

  it('одновременная регистрация с одним username даёт ровно один успех', async () => {
    const results = await Promise.all([
      register({
        email: 'first@example.com',
        password: 'Passw0rd!',
        username: 'same_name',
      }),
      register({
        email: 'second@example.com',
        password: 'Passw0rd!',
        username: 'same_name',
      }),
    ]);

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);

    const conflict = results.find((r) => r.status === 409);
    expect(conflict).toBeDefined();
    expect(JSON.stringify(conflict!.body)).toContain('Username');
  });

  it('одновременная регистрация с одним email даёт ровно один успех', async () => {
    const results = await Promise.all([
      register({
        email: 'same@example.com',
        password: 'Passw0rd!',
        username: 'name_one',
      }),
      register({
        email: 'same@example.com',
        password: 'Passw0rd!',
        username: 'name_two',
      }),
    ]);

    expect(results.filter((r) => r.status === 201)).toHaveLength(1);

    const conflict = results.find((r) => r.status === 409);
    expect(conflict).toBeDefined();
    expect(JSON.stringify(conflict!.body)).toContain('email');
  });
});
