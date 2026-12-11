import 'dotenv/config';
import { randomUUID } from 'crypto';
import { ConfigService } from '@nestjs/config';
import { RedisService } from '../src/redis/redis.service';

describe('AUTH-16 · отзыв семейства при повторе', () => {
  let service: RedisService;
  let userId: string;

  beforeAll(async () => {
    const config = {
      get: (k: string, def?: unknown) => process.env[k] ?? def,
    } as unknown as ConfigService;

    service = new RedisService(config);
    await service.onModuleInit();
  });

  afterAll(async () => {
    await service.onModuleDestroy();
  });

  beforeEach(() => {
    userId = `family-test-${randomUUID()}`;
  });

  afterEach(async () => {
    await service.invalidateAllUserSessions(userId);
  });

  const indexKey = () => `sessions:{${userId}}`;
  const familyKey = (f: string) => `session_family:{${userId}}:${f}`;

  it('повтор отзывает семейство — сессия вора тоже мертва', async () => {
    const family = randomUUID();
    const stolen = randomUUID();
    await service.saveRefreshToken(userId, stolen, 3600, family);

    // Вор обменивает украденный токен первым.
    const thief = randomUUID();
    expect(
      await service.rotateRefreshToken(userId, stolen, thief, 3600, family),
    ).toBe(true);
    expect(await service.isRefreshTokenValid(userId, thief)).toBe(true);

    // Жертва предъявляет свой уже потреблённый токен.
    const victim = randomUUID();
    expect(
      await service.rotateRefreshToken(userId, stolen, victim, 3600, family),
    ).toBe(false);

    expect(await service.isRefreshTokenValid(userId, thief)).toBe(false);
    expect(await service.isRefreshTokenValid(userId, victim)).toBe(false);
    expect(await service.client.zcard(indexKey())).toBe(0);
    expect(await service.client.exists(familyKey(family))).toBe(0);
  });

  it('другие семейства того же пользователя не страдают', async () => {
    const f1 = randomUUID();
    const f2 = randomUUID();
    const a = randomUUID();
    const other = randomUUID();

    await service.saveRefreshToken(userId, a, 3600, f1);
    await service.saveRefreshToken(userId, other, 3600, f2);

    const b = randomUUID();
    await service.rotateRefreshToken(userId, a, b, 3600, f1);
    await service.rotateRefreshToken(userId, a, randomUUID(), 3600, f1);

    expect(await service.isRefreshTokenValid(userId, other)).toBe(true);
    expect(await service.client.exists(familyKey(f2))).toBe(1);
  });

  it('легаси-токен без family: ротация работает, отзыв не срабатывает', async () => {
    const a = randomUUID();
    await service.saveRefreshToken(userId, a, 3600);

    const b = randomUUID();
    expect(await service.rotateRefreshToken(userId, a, b, 3600)).toBe(true);
    expect(await service.isRefreshTokenValid(userId, b)).toBe(true);

    expect(
      await service.rotateRefreshToken(userId, a, randomUUID(), 3600),
    ).toBe(false);
    expect(await service.isRefreshTokenValid(userId, b)).toBe(true);
  });

  it('logout удаляет ключ семейства', async () => {
    const family = randomUUID();
    const a = randomUUID();
    await service.saveRefreshToken(userId, a, 3600, family);

    await service.invalidateRefreshToken(userId, a);

    expect(await service.client.exists(familyKey(family))).toBe(0);
  });

  it('logout-all удаляет ключи всех семейств', async () => {
    const f1 = randomUUID();
    const f2 = randomUUID();
    await service.saveRefreshToken(userId, randomUUID(), 3600, f1);
    await service.saveRefreshToken(userId, randomUUID(), 3600, f2);

    await service.invalidateAllUserSessions(userId);

    expect(await service.client.exists(familyKey(f1))).toBe(0);
    expect(await service.client.exists(familyKey(f2))).toBe(0);
  });
});
