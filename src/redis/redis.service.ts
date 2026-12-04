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

  /**
   * AUTH-03: проверка старого токена, его удаление и запись нового —
   * одна атомарная операция. Раздельные GET/DEL давали replay-окно:
   * два параллельных запроса с одним токеном проходили проверку оба.
   *
   * KEYS[1] — старый refresh-ключ
   * KEYS[2] — индекс сессий пользователя
   * KEYS[3] — новый refresh-ключ
   * ARGV[1] — старый tokenId, ARGV[2] — новый tokenId, ARGV[3] — TTL
   */
  private static readonly ROTATE_SCRIPT = `
    if redis.call('GET', KEYS[1]) ~= 'valid' then
      return 0
    end
    redis.call('DEL', KEYS[1])
    redis.call('SREM', KEYS[2], ARGV[1])
    redis.call('SET', KEYS[3], 'valid', 'EX', ARGV[3])
    redis.call('SADD', KEYS[2], ARGV[2])
    redis.call('EXPIRE', KEYS[2], ARGV[3])
    return 1
  `;

  constructor(private readonly configService: ConfigService) {
    const host = this.configService.get<string>('REDIS_HOST', 'localhost');
    const port = this.configService.get<number>('REDIS_PORT', 6379);
    const password = this.configService.get<string>('REDIS_PASSWORD');

    this.redisClient = new Redis({
      host,
      port,
      password: password || undefined,
      lazyConnect: false,

      // REDIS-08: без этих опций при недоступном Redis команды копятся
      // в offline-очереди и ретраятся 20 раз — HTTP-запросы висят минутами.
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 2000,
      connectTimeout: 5000,

      // REDIS-11: реконнект бесконечный (сдаться = остаться без Redis навсегда),
      // но задержка ограничена, а логируются не все попытки — иначе флуд.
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
   * Прямой доступ к экземпляру ioredis для команд, не покрытых обёртками.
   */
  get client(): Redis {
    return this.redisClient;
  }

  /**
   * Ждёт готовности соединения максимум 3 секунды.
   * С `enableOfflineQueue: false` команда, отправленная до `ready`, падает
   * вместо ожидания — это ловило бы нас на boot и в тестах.
   * Не бросает: падение приложения из-за медленного Redis хуже degraded-режима,
   * о котором сообщит health-эндпоинт.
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
   * Корректно закрывает соединение: QUIT дожидается ответов на отправленные
   * команды, в отличие от disconnect(), который рвёт сокет сразу.
   */
  async onModuleDestroy(): Promise<void> {
    this.logger.log('Закрываем соединение с Redis...');
    await this.client.quit();
  }

  /**
   * Ключ конкретной сессии: `refresh_token:<userId>:<tokenId>`.
   */
  private refreshKey(userId: string, tokenId: string): string {
    return `refresh_token:${userId}:${tokenId}`;
  }

  /**
   * SET-индекс сессий пользователя: `sessions:<userId>`.
   * Заменяет перебор KEYS по всему keyspace.
   */
  private sessionIndexKey(userId: string): string {
    return `sessions:${userId}`;
  }

  /**
   * Сохраняет сессию и добавляет её в индекс пользователя.
   *
   * TTL индекса обновляется до TTL новой сессии: члены SET не имеют
   * собственного TTL, и без этого истёкшие tokenId копились бы вечно.
   * Индекс всегда переживает самого молодого члена и исчезает вместе с ним.
   *
   * @param ttlSeconds время жизни сессии в секундах
   */
  async saveRefreshToken(
    userId: string,
    tokenId: string,
    ttlSeconds: number,
  ): Promise<void> {
    const index = this.sessionIndexKey(userId);

    await this.redisClient
      .multi()
      .set(this.refreshKey(userId, tokenId), 'valid', 'EX', ttlSeconds)
      .sadd(index, tokenId)
      .expire(index, ttlSeconds)
      .exec();
  }

  /**
   * Проверяет, существует ли сессия. Не изменяет состояние.
   */
  async isRefreshTokenValid(userId: string, tokenId: string): Promise<boolean> {
    const result = await this.redisClient.get(this.refreshKey(userId, tokenId));
    return result === 'valid';
  }

  /**
   * Атомарно потребляет старый refresh-токен и создаёт новый (rotation).
   *
   * Возвращает `false`, если старый токен уже был использован или истёк —
   * это и есть обнаружение повторного использования. Состояние в Redis
   * при этом не меняется.
   *
   * Lua, а не GETDEL: работает на любом Redis >= 2.6 и позволяет обновить
   * индекс сессий в той же операции.
   *
   * @returns true, если ротация выполнена
   */
  async rotateRefreshToken(
    userId: string,
    oldTokenId: string,
    newTokenId: string,
    ttlSeconds: number,
  ): Promise<boolean> {
    const result = await this.redisClient.eval(
      RedisService.ROTATE_SCRIPT,
      3,
      this.refreshKey(userId, oldTokenId),
      this.sessionIndexKey(userId),
      this.refreshKey(userId, newTokenId),
      oldTokenId,
      newTokenId,
      String(ttlSeconds),
    );

    return result === 1;
  }

  /**
   * Инвалидирует одну сессию и убирает её из индекса (logout).
   */
  async invalidateRefreshToken(userId: string, tokenId: string): Promise<void> {
    await this.redisClient
      .multi()
      .del(this.refreshKey(userId, tokenId))
      .srem(this.sessionIndexKey(userId), tokenId)
      .exec();
  }

  /**
   * Инвалидирует все сессии пользователя.
   *
   * REDIS-01: KEYS блокирует однопоточный Redis на всё время перебора
   * keyspace. Индекс даёт O(M) по сессиям одного юзера.
   */
  async invalidateAllUserSessions(userId: string): Promise<void> {
    const index = this.sessionIndexKey(userId);
    const tokenIds = await this.redisClient.smembers(index);

    const batch = this.redisClient.multi();
    for (const tokenId of tokenIds) {
      batch.del(this.refreshKey(userId, tokenId));
    }
    batch.del(index);

    await batch.exec();
  }

  /**
   * Сохраняет токен сброса пароля со значением userId.
   *
   * @param ttlSeconds по умолчанию 900 (15 минут)
   */
  async savePasswordResetToken(
    userId: string,
    token: string,
    ttlSeconds = 900,
  ): Promise<void> {
    const key = `password_reset:${token}`;
    await this.redisClient.set(key, userId, 'EX', ttlSeconds);
  }

  /**
   * Возвращает userId по токену сброса или null, если токен невалиден.
   */
  async getUserIdByPasswordResetToken(token: string): Promise<string | null> {
    const key = `password_reset:${token}`;
    return this.redisClient.get(key);
  }

  /**
   * Удаляет использованный токен сброса, исключая повторное применение.
   */
  async invalidatePasswordResetToken(token: string): Promise<void> {
    const key = `password_reset:${token}`;
    await this.redisClient.del(key);
  }
}
