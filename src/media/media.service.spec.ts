import {
  BadRequestException,
  ForbiddenException,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaService } from './media.service';

const env: Record<string, string> = {
  S3_BUCKET_NAME: 'media',
  S3_PUBLIC_URL: 'http://localhost:9000/media',
  S3_ENDPOINT: 'http://localhost:9000',
  S3_ACCESS_KEY: 'key',
  S3_SECRET_KEY: 'secret',
  S3_REGION: 'us-east-1',
  S3_USE_SSL: 'false',
};

type WithClient = { s3Client: { send: jest.Mock } };

describe('MediaService', () => {
  let service: MediaService;
  let send: jest.Mock;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);

    const config = {
      getOrThrow: (key: string) => env[key],
      get: (key: string, def?: unknown) => env[key] ?? def,
    } as unknown as ConfigService;

    service = new MediaService(config);
    send = jest.fn();
    (service as unknown as WithClient).s3Client = { send };
  });

  afterEach(() => jest.restoreAllMocks());

  it('MEDIA-02: разбивает удаление на чанки по 1000', async () => {
    send.mockResolvedValue({});
    const keys = Array.from({ length: 2500 }, (_, i) => `recipes/f${i}.webp`);

    const deleted = await service.deleteFiles(keys);

    expect(send).toHaveBeenCalledTimes(3);
    expect(deleted).toBe(2500);
  });

  it('MEDIA-02: сбой одного чанка не отменяет остальные', async () => {
    send.mockRejectedValueOnce(new Error('boom')).mockResolvedValue({});

    const keys = Array.from({ length: 2000 }, (_, i) => `recipes/f${i}.webp`);
    const deleted = await service.deleteFiles(keys);

    expect(send).toHaveBeenCalledTimes(2);
    expect(deleted).toBe(1000);
  });

  it('MEDIA-01: провал копирования бросает ошибку, а не возвращает temp-URL', async () => {
    send.mockRejectedValue(new Error('copy failed'));

    await expect(
      service.moveToPermanent(
        'temp/user-1/abc.webp',
        'avatars',
        'user-1',
        'user-1',
      ),
    ).rejects.toThrow(BadRequestException);
  });

  it('MEDIA-03: чужой temp-файл закрепить нельзя', async () => {
    await expect(
      service.moveToPermanent(
        'temp/victim/abc.webp',
        'avatars',
        'attacker',
        'attacker',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(send).not.toHaveBeenCalled();
  });
});
