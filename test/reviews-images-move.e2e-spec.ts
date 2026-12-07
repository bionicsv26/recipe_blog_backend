import { INestApplication } from '@nestjs/common';
import { Role } from '@prisma/client';
import request from 'supertest';
import sharp from 'sharp';
import { createTestApp } from './utils/test-app';
import { resetState } from './utils/reset';
import { createUser, createRecipe, loginAs } from './utils/factories';
import { PrismaService } from '../src/prisma/prisma.service';

describe('UPL-04 · картинки отзывов закрепляются', () => {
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

  it('temp-URL превращается в постоянный при сохранении отзыва', async () => {
    const chef = await createUser(app, { role: Role.CHEF });
    const reader = await createUser(app, { role: Role.USER });
    const recipe = await createRecipe(app, { authorId: chef.id });
    const token = (await loginAs(app, reader.email)).accessToken;

    const png = await sharp({
      create: { width: 40, height: 30, channels: 3, background: '#ff0000' },
    })
      .png()
      .toBuffer();

    const upload = await request(app.getHttpServer())
      .post('/uploads/image')
      .query({ folder: 'temp' })
      .set('Authorization', `Bearer ${token}`)
      .attach('file', png, { filename: 'photo.png', contentType: 'image/png' });

    if (upload.status !== 200) {
      console.log(upload.status, JSON.stringify(upload.body));
    }

    expect(upload.status).toBe(200);
    expect(upload.body.url).toContain('/temp/');

    await request(app.getHttpServer())
      .post(`/recipes/${recipe.id}/reviews`)
      .set('Authorization', `Bearer ${token}`)
      .send({
        rating: 5,
        comment: 'Отличный рецепт',
        images: [{ url: upload.body.url, order: 0 }],
      })
      .expect(200);

    const stored = await app.get(PrismaService).reviewImage.findFirst({
      select: { url: true },
    });

    expect(stored?.url).toContain('/reviews/');
    expect(stored?.url).not.toContain('/temp/');
  });
});
