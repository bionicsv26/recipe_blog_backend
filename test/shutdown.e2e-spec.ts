import { S3Client } from '@aws-sdk/client-s3';
import { createTestApp } from './utils/test-app';

describe('Graceful shutdown', () => {
  afterEach(() => jest.restoreAllMocks());

  it('S3-клиент закрывается при остановке приложения', async () => {
    const destroy = jest.spyOn(S3Client.prototype, 'destroy');
    const app = await createTestApp();

    await app.close();

    expect(destroy).toHaveBeenCalled();
  });
});
