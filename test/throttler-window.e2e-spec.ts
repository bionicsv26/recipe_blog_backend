import 'dotenv/config';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../src/redis/redis.service';
import { RedisThrottlerStorage } from '../src/throttler/redis-throttler.storage';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe('THROTTLE-02 · скользящее окно', () => {
  let redis: RedisService;
  let storage: RedisThrottlerStorage;
  let key: string;

  beforeAll(async () => {
    const config = {
      get: (k: string, def?: unknown) => process.env[k] ?? def,
    } as unknown as ConfigService;

    redis = new RedisService(config);
    await redis.onModuleInit();
    storage = new RedisThrottlerStorage(redis);
  });

  afterAll(async () => {
    await redis.onModuleDestroy();
  });

  beforeEach(() => {
    key = `win-${randomUUID()}`;
  });

  afterEach(async () => {
    const counter = `throttle:default:{${key}}`;
    await redis.client.del(counter, `${counter}:block`);
  });

  it('остаток окна возвращается в секундах, не в миллисекундах', async () => {
    const record = await storage.increment(key, 200, 10, 0, 'default');

    expect(record.timeToExpire).toBe(1);
  });

  it('hit истекает по отдельности, а не всё окно сразу', async () => {
    await storage.increment(key, 200, 3, 0, 'default');
    await sleep(50);
    await storage.increment(key, 200, 3, 0, 'default');
    await sleep(50);
    await storage.increment(key, 200, 3, 0, 'default');

    // Первый hit успел истечь, два свежих остались.
    await sleep(120);
    const record = await storage.increment(key, 200, 3, 0, 'default');

    // Фиксированное окно обнулилось бы целиком и дало 1.
    expect(record.totalHits).toBe(3);
  });

  it('блокировка живёт отдельным ключом и не растит счётчик', async () => {
    await storage.increment(key, 60000, 2, 1000, 'default');
    await storage.increment(key, 60000, 2, 1000, 'default');

    const third = await storage.increment(key, 60000, 2, 1000, 'default');
    expect(third.isBlocked).toBe(true);
    expect(third.totalHits).toBe(3);
    expect(third.timeToBlockExpire).toBe(1);

    const fourth = await storage.increment(key, 60000, 2, 1000, 'default');
    expect(fourth.isBlocked).toBe(true);
    expect(fourth.totalHits).toBe(3);
  });
});
