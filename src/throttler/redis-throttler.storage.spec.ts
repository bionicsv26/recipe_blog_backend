import { Logger } from '@nestjs/common';
import { RedisThrottlerStorage } from './redis-throttler.storage';
import { RedisService } from '../redis/redis.service';

describe('RedisThrottlerStorage · fail-open', () => {
  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  const setup = () => {
    const redis = {
      client: { eval: jest.fn().mockRejectedValue(new Error('redis down')) },
    };
    const storage = new RedisThrottlerStorage(redis as unknown as RedisService);
    return { storage, redis };
  };

  it('при отказе Redis запрос пропускается', async () => {
    const { storage } = setup();

    const record = await storage.increment('k', 60000, 60, 0, 'default');

    expect(record.isBlocked).toBe(false);
    expect(record.totalHits).toBe(0);
  });

  it('отказ не превращается в блокировку и не бросает', async () => {
    const { storage, redis } = setup();

    for (let i = 0; i < 5; i++) {
      await expect(
        storage.increment('k', 60000, 1, 60000, 'default'),
      ).resolves.toMatchObject({ isBlocked: false });
    }

    expect(redis.client.eval).toHaveBeenCalledTimes(5);
  });
});
