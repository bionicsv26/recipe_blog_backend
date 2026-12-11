import {
  Injectable,
  OnModuleDestroy,
  OnModuleInit,
  Logger,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Redis from 'ioredis';

@Injectable()
export class RedisService implements OnModuleInit, OnModuleDestroy {
  private readonly redisClient: Redis;
  private readonly logger = new Logger(RedisService.name);
  private readonly maxSessions: number;

  /**
   * AUTH-15 + AUTH-16: регистрация сессии с вытеснением старейших.
   *
   * KEYS[1] — ZSET-индекс, KEYS[2] — refresh-ключ, KEYS[3] — ключ семейства.
   * ARGV[1] — tokenId, ARGV[2] — TTL, ARGV[3] — лимит, ARGV[4] — now,
   * ARGV[5] — префикс refresh-ключей, ARGV[6] — family, ARGV[7] — префикс семейств.
   *
   * Значение refresh-ключа — family (или 'valid' для легаси). Это позволяет
   * вытеснению и logout удалить ключ семейства, не имея отдельного индекса.
   */
  private static readonly ADD_SESSION_SCRIPT = `
    if redis.call('TYPE', KEYS[1])['ok'] == 'set' then
      local members = redis.call('SMEMBERS', KEYS[1])
      redis.call('DEL', KEYS[1])
      for i = 1, #members do
        redis.call('ZADD', KEYS[1], 0, members[i])
      end
    end

    redis.call('SET', KEYS[2], ARGV[6], 'EX', ARGV[2])
    if ARGV[6] ~= 'valid' then
      redis.call('SET', KEYS[3], ARGV[1], 'EX', ARGV[2])
    end
    redis.call('ZADD', KEYS[1], ARGV[4], ARGV[1])
    redis.call('EXPIRE', KEYS[1], ARGV[2])

    local evicted = {}
    local excess = redis.call('ZCARD', KEYS[1]) - tonumber(ARGV[3])
    if excess > 0 then
      local old = redis.call('ZRANGE', KEYS[1], 0, excess - 1)
      for i = 1, #old do
        local key = ARGV[5] .. old[i]
        local fam = redis.call('GET', key)
        if fam and fam ~= 'valid' then
          redis.call('DEL', ARGV[7] .. fam)
        end
        redis.call('DEL', key)
        redis.call('ZREM', KEYS[1], old[i])
        evicted[#evicted + 1] = old[i]
      end
    end

    return evicted
  `;

  /**
   * AUTH-03 + AUTH-16: атомарная ротация, при повторе — отзыв семейства.
   *
   * KEYS[1] — старый refresh-ключ, KEYS[2] — индекс,
   * KEYS[3] — новый refresh-ключ, KEYS[4] — ключ семейства.
   * ARGV[1] — старый tokenId, ARGV[2] — новый, ARGV[3] — TTL,
   * ARGV[4] — now, ARGV[5] — префикс refresh-ключей, ARGV[6] — family.
   *
   * Если старый ключ отсутствует, токен уже был потреблён (или истёк).
   * Читаем актуальный tokenId семейства и убиваем его: вор и жертва
   * разлогиниваются оба. Score переносится — возраст считается от логина.
   */
  private static readonly ROTATE_SCRIPT = `
    if redis.call('TYPE', KEYS[2])['ok'] == 'set' then
      local members = redis.call('SMEMBERS', KEYS[2])
      redis.call('DEL', KEYS[2])
      for i = 1, #members do
        redis.call('ZADD', KEYS[2], 0, members[i])
      end
    end

    if not redis.call('GET', KEYS[1]) then
      local current = redis.call('GET', KEYS[4])
      if current then
        redis.call('DEL', ARGV[5] .. current)
        redis.call('ZREM', KEYS[2], current)
        redis.call('DEL', KEYS[4])
        return 2
      end
      return 0
    end

    local score = redis.call('ZSCORE', KEYS[2], ARGV[1]) or ARGV[4]

    redis.call('DEL', KEYS[1])
    redis.call('ZREM', KEYS[2], ARGV[1])
    redis.call('SET', KEYS[3], ARGV[6], 'EX', ARGV[3])
    if ARGV[6] ~= 'valid' then
      redis.call('SET', KEYS[4], ARGV[2], 'EX', ARGV[3])
    end
    redis.call('ZADD', KEYS[2], score, ARGV[2])
    redis.call('EXPIRE', KEYS[2], ARGV[3])
    return 1
  `;

  /**
   * Удаляет сессию, её член индекса и ключ семейства.
   * KEYS[1] — индекс, KEYS[2] — refresh-ключ.
   * ARGV[1] — tokenId, ARGV[2] — префикс семейств.
   */
  private static readonly REMOVE_SESSION_SCRIPT = `
    local fam = redis.call('GET', KEYS[2])
    if fam and fam ~= 'valid' then
      redis.call('DEL', ARGV[2] .. fam)
    end

    local t = redis.call('TYPE', KEYS[1])['ok']
    if t == 'set' then
      redis.call('SREM', KEYS[1], ARGV[1])
    elseif t == 'zset' then
      redis.call('ZREM', KEYS[1], ARGV[1])
    end
    redis.call('DEL', KEYS[2])
    return 1
  `;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('REDIS_HOST', 'localhost');
    const port = this.configService.get<number>('REDIS_PORT', 6379);
    const password = this.configService.get<string>('REDIS_PASSWORD');

    this.maxSessions = Number(
      this.configService.get<string>('MAX_SESSIONS_PER_USER', '5'),
    );

    this.redisClient = new Redis({
      host,
      port,
      password: password || undefined,
      lazyConnect: false,

      // REDIS-08: без этих опций команды копятся в offline-очереди.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 2000,
      connectTimeout: 5000,

      // REDIS-11: реконнект бесконечный, задержка ограничена, лог не флудит.
      retryStrategy: (times) => {
        const delay = Math.min(times * 200, 2000);
        if (times === 1 || times % 10 === 0) {
          this.logger.warn(`Redis reconnect #${times}, delay ${delay}ms`);
        }
        return delay;
      },
    });

    this.redisClient.on('connect', () => {
      this.logger.log(`Connected to Redis at ${host}:${port}`);
    });

    this.redisClient.on('error', (err) => {
      this.logger.error('Redis connection error:', err);
    });
  }

  /**
   * Прямой доступ к ioredis для команд вне обёрток.
   */
  get client(): Redis {
    return this.redisClient;
  }

  /**
   * Ждёт готовности максимум 3 секунды, не бросает.
   */
  async onModuleInit(): Promise<void> {
    if (this.redisClient.status === 'ready') return;

    await new Promise<void>((resolve) => {
      const finish = () => {
        clearTimeout(timer);
        this.redisClient.off('ready', finish);
        resolve();
      };
      const timer = setTimeout(() => {
        this.logger.warn('Redis не готов к моменту старта приложения');
        finish();
      }, 3000);

      this.redisClient.once('ready', finish);
    });
  }

  /**
   * QUIT дожидается ответов на отправленные команды.
   */
  async onModuleDestroy(): Promise<void> {
    this.logger.log('Закрываем соединение с Redis...');
    await this.client.quit();
  }

  private refreshKey(userId: string, tokenId: string): string {
    return `refresh_token:{${userId}}:${tokenId}`;
  }

  private refreshPrefix(userId: string): string {
    return `refresh_token:{${userId}}:`;
  }

  /**
   * Ключ семейства: хранит актуальный tokenId цепочки.
   */
  private familyKey(userId: string, family: string): string {
    return `session_family:{${userId}}:${family}`;
  }

  private familyPrefix(userId: string): string {
    return `session_family:{${userId}}:`;
  }

  private sessionIndexKey(userId: string): string {
    return `sessions:{${userId}}`;
  }

  /**
   * Регистрирует сессию, вытесняя старейшие сверх лимита.
   *
   * @param family идентификатор цепочки; без него — легаси-режим без отзыва
   * @returns tokenId вытесненных сессий
   */
  async saveRefreshToken(
    userId: string,
    tokenId: string,
    ttlSeconds: number,
    family?: string,
  ): Promise<string[]> {
    const value = family ?? 'valid';

    const evicted = await this.redisClient.eval(
      RedisService.ADD_SESSION_SCRIPT,
      3,
      this.sessionIndexKey(userId),
      this.refreshKey(userId, tokenId),
      this.familyKey(userId, value),
      tokenId,
      String(ttlSeconds),
      String(this.maxSessions),
      String(Date.now()),
      this.refreshPrefix(userId),
      value,
      this.familyPrefix(userId),
    );

    return Array.isArray(evicted) ? evicted.map(String) : [];
  }

  /**
   * Проверяет, существует ли сессия. Значение может быть 'valid' или family.
   */
  async isRefreshTokenValid(userId: string, tokenId: string): Promise<boolean> {
    const result = await this.redisClient.get(this.refreshKey(userId, tokenId));
    return result !== null;
  }

  /**
   * Атомарная ротация. При повторном использовании отзывает всё семейство.
   *
   * @param family цепочка из payload; без него отзыв семейства не выполняется
   * @returns true, если ротация выполнена
   */
  async rotateRefreshToken(
    userId: string,
    oldTokenId: string,
    newTokenId: string,
    ttlSeconds: number,
    family?: string,
  ): Promise<boolean> {
    const value = family ?? 'valid';

    const result = await this.redisClient.eval(
      RedisService.ROTATE_SCRIPT,
      4,
      this.refreshKey(userId, oldTokenId),
      this.sessionIndexKey(userId),
      this.refreshKey(userId, newTokenId),
      this.familyKey(userId, value),
      oldTokenId,
      newTokenId,
      String(ttlSeconds),
      String(Date.now()),
      this.refreshPrefix(userId),
      value,
    );

    if (result === 2) {
      this.logger.warn(
        `AUTH-16: повторное использование refresh-токена, ` +
          `семейство отозвано (user ${userId})`,
      );
      return false;
    }

    return result === 1;
  }

  /**
   * Инвалидирует одну сессию вместе с ключом семейства.
   */
  async invalidateRefreshToken(userId: string, tokenId: string): Promise<void> {
    await this.redisClient.eval(
      RedisService.REMOVE_SESSION_SCRIPT,
      2,
      this.sessionIndexKey(userId),
      this.refreshKey(userId, tokenId),
      tokenId,
      this.familyPrefix(userId),
    );
  }

  /**
   * Инвалидирует все сессии пользователя и ключи их семейств.
   */
  async invalidateAllUserSessions(userId: string): Promise<void> {
    const index = this.sessionIndexKey(userId);
    const type = await this.redisClient.type(index);

    const tokenIds =
      type === 'zset'
        ? await this.redisClient.zrange(index, '0', '-1')
        : type === 'set'
          ? await this.redisClient.smembers(index)
          : [];

    const batch = this.redisClient.multi();

    if (tokenIds.length > 0) {
      const keys = tokenIds.map((id) => this.refreshKey(userId, id));
      const families = await this.redisClient.mget(...keys);

      for (const family of families) {
        if (family && family !== 'valid') {
          batch.del(this.familyKey(userId, family));
        }
      }
      for (const key of keys) {
        batch.del(key);
      }
    }

    batch.del(index);
    await batch.exec();
  }

  /**
   * Сохраняет токен сброса пароля со значением userId.
   */
  async savePasswordResetToken(
    userId: string,
    token: string,
    ttlSeconds = 900,
  ): Promise<void> {
    await this.redisClient.set(
      `password_reset:${token}`,
      userId,
      'EX',
      ttlSeconds,
    );
  }

  /**
   * Возвращает userId по токену сброса или null.
   */
  async getUserIdByPasswordResetToken(token: string): Promise<string | null> {
    return this.redisClient.get(`password_reset:${token}`);
  }

  /**
   * Удаляет использованный токен сброса.
   */
  async invalidatePasswordResetToken(token: string): Promise<void> {
    await this.redisClient.del(`password_reset:${token}`);
  }
}
