import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';

const cookiesOf = (res: request.Response): string[] =>
  (res.headers['set-cookie'] as unknown as string[]) ?? [];

const pathOf = (cookie: string) => /Path=([^;]+)/i.exec(cookie)?.[1];

describe('AUTH-01 · очистка refresh-cookie', () => {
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

  const login = async () => {
    const http = () => request(app.getHttpServer());
    await http().post('/auth/register').send({
      email: 'cookie@example.com',
      password: 'Passw0rd!',
      username: 'cookie_user',
    });

    const res = await http()
      .post('/auth/login')
      .send({ email: 'cookie@example.com', password: 'Passw0rd!' });

    const cookie = cookiesOf(res).find((c) => c.startsWith('refreshToken='));
    expect(cookie).toBeDefined();

    return { token: res.body.accessToken as string, cookie: cookie! };
  };

  it('logout очищает cookie с тем же Path', async () => {
    const { token, cookie } = await login();
    expect(pathOf(cookie)).toBe('/auth');

    const res = await request(app.getHttpServer())
      .post('/auth/logout')
      .set('Authorization', `Bearer ${token}`)
      .set('Cookie', cookie)
      .expect(200);

    const cleared = cookiesOf(res).find((c) => c.startsWith('refreshToken='));
    expect(cleared).toBeDefined();
    expect(pathOf(cleared!)).toBe(pathOf(cookie));
    expect(cleared).toMatch(/Expires=Thu, 01 Jan 1970/i);
  });

  it('logout-all очищает cookie с тем же Path', async () => {
    const { token, cookie } = await login();

    const res = await request(app.getHttpServer())
      .post('/auth/logout-all')
      .set('Authorization', `Bearer ${token}`)
      .set('Cookie', cookie)
      .expect(200);

    const cleared = cookiesOf(res).find((c) => c.startsWith('refreshToken='));
    expect(cleared).toBeDefined();
    expect(pathOf(cleared!)).toBe(pathOf(cookie));
  });
});
