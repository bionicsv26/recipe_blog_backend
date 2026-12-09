import 'dotenv/config';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../src/redis/redis.service';

const tick = () => new Promise((r) => setTimeout(r, 2));

describe('AUTH-15 · лимит сессий', () => {
  let service: RedisService;
  let userId: string;

  beforeAll(async () => {
    const config = {
      get: (key: string, def?: unknown) => process.env[key] ?? def,
    } as unknown as ConfigService;

    service = new RedisService(config);
    await service.onModuleInit();
  });

  afterAll(async () => {
    await service.onModuleDestroy();
  });

  beforeEach(() => {
    userId = `limit-test-${randomUUID()}`;
  });

  afterEach(async () => {
    await service.invalidateAllUserSessions(userId);
  });

  const indexKey = () => `sessions:{${userId}}`;
  const refreshKey = (t: string) => `refresh_token:{${userId}}:${t}`;

  it('шестой логин вытесняет первый и удаляет его ключ', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) {
      const id = randomUUID();
      ids.push(id);
      await service.saveRefreshToken(userId, id, 3600);
      await tick();
    }

    expect(await service.client.zcard(indexKey())).toBe(5);
    expect(await service.isRefreshTokenValid(userId, ids[0])).toBe(false);
    expect(await service.isRefreshTokenValid(userId, ids[5])).toBe(true);
  });

  it('вытеснение возвращает tokenId и не трогает свежие сессии', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = randomUUID();
      ids.push(id);
      await service.saveRefreshToken(userId, id, 3600);
      await tick();
    }

    const sixth = randomUUID();
    const evicted = await service.saveRefreshToken(userId, sixth, 3600);

    expect(evicted).toEqual([ids[0]]);
    for (const id of [...ids.slice(1), sixth]) {
      expect(await service.isRefreshTokenValid(userId, id)).toBe(true);
    }
  });

  it('ротация не освежает возраст сессии', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) {
      const id = randomUUID();
      ids.push(id);
      await service.saveRefreshToken(userId, id, 3600);
      await tick();
    }

    const rotated = randomUUID();
    expect(
      await service.rotateRefreshToken(userId, ids[0], rotated, 3600),
    ).toBe(true);

    await tick();
    const evicted = await service.saveRefreshToken(userId, randomUUID(), 3600);

    expect(evicted).toEqual([rotated]);
  });

  it('легаси SET мигрирует в ZSET без ошибки', async () => {
    const legacy = randomUUID();
    await service.client.sadd(indexKey(), legacy);
    await service.client.set(refreshKey(legacy), 'valid', 'EX', 3600);

    const fresh = randomUUID();
    await service.saveRefreshToken(userId, fresh, 3600);

    expect(await service.client.type(indexKey())).toBe('zset');
    expect(await service.client.zscore(indexKey(), legacy)).toBe('0');
    expect(await service.isRefreshTokenValid(userId, legacy)).toBe(true);
  });

  it('logout-all работает и на легаси SET', async () => {
    const legacy = randomUUID();
    await service.client.sadd(indexKey(), legacy);
    await service.client.set(refreshKey(legacy), 'valid', 'EX', 3600);

    await service.invalidateAllUserSessions(userId);

    expect(await service.isRefreshTokenValid(userId, legacy)).toBe(false);
    expect(await service.client.exists(indexKey())).toBe(0);
  });
});
