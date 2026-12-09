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
   * AUTH-15: регистрирует сессию и вытесняет старейшие сверх лимита.
   *
   * KEYS[1] — ZSET-индекс сессий, KEYS[2] — новый refresh-ключ.
   * ARGV[1] — tokenId, ARGV[2] — TTL, ARGV[3] — лимит,
   * ARGV[4] — now (мс), ARGV[5] — префикс refresh-ключей.
   *
   * Первый блок мигрирует легаси SET в ZSET на месте: старым членам ставим
   * score 0, их возраст неизвестен, считаем старейшими. Атомарно, поэтому
   * окно двойного чтения при деплое не нужно.
   *
   * Ключи вытесняемых сессий строятся из префикса внутри скрипта — допустимо
   * для одиночного Redis. Для кластера потребуются hash-tags
   * (`refresh_token:{userId}:tokenId`), чтобы все ключи легли в один слот.
   *
   * Возвращает список вытесненных tokenId.
   */
  private static readonly ADD_SESSION_SCRIPT = `
    if redis.call('TYPE', KEYS[1])['ok'] == 'set' then
      local members = redis.call('SMEMBERS', KEYS[1])
      redis.call('DEL', KEYS[1])
      for i = 1, #members do
        redis.call('ZADD', KEYS[1], 0, members[i])
      end
    end

    redis.call('SET', KEYS[2], 'valid', 'EX', ARGV[2])
    redis.call('ZADD', KEYS[1], ARGV[4], ARGV[1])
    redis.call('EXPIRE', KEYS[1], ARGV[2])

    local evicted = {}
    local excess = redis.call('ZCARD', KEYS[1]) - tonumber(ARGV[3])
    if excess > 0 then
      local old = redis.call('ZRANGE', KEYS[1], 0, excess - 1)
      for i = 1, #old do
        redis.call('DEL', ARGV[5] .. old[i])
        redis.call('ZREM', KEYS[1], old[i])
        evicted[#evicted + 1] = old[i]
      end
    end

    return evicted
  `;

  /**
   * AUTH-03 + AUTH-15: атомарная ротация с сохранением возраста сессии.
   *
   * KEYS[1] — старый refresh-ключ, KEYS[2] — индекс, KEYS[3] — новый ключ.
   * ARGV[1] — старый tokenId, ARGV[2] — новый, ARGV[3] — TTL, ARGV[4] — now.
   *
   * Score переносится со старого члена: возраст устройства считается от
   * логина, а не от последнего refresh. Иначе активное устройство вечно
   * обновляло бы score и никогда не вытеснялось.
   *
   * Возвращает 0, если старый токен уже использован или истёк — это и есть
   * обнаружение повторного использования; состояние при этом не меняется.
   */
  private static readonly ROTATE_SCRIPT = `
    if redis.call('TYPE', KEYS[2])['ok'] == 'set' then
      local members = redis.call('SMEMBERS', KEYS[2])
      redis.call('DEL', KEYS[2])
      for i = 1, #members do
        redis.call('ZADD', KEYS[2], 0, members[i])
      end
    end

    if redis.call('GET', KEYS[1]) ~= 'valid' then
      return 0
    end

    local score = redis.call('ZSCORE', KEYS[2], ARGV[1]) or ARGV[4]

    redis.call('DEL', KEYS[1])
    redis.call('ZREM', KEYS[2], ARGV[1])
    redis.call('SET', KEYS[3], 'valid', 'EX', ARGV[3])
    redis.call('ZADD', KEYS[2], score, ARGV[2])
    redis.call('EXPIRE', KEYS[2], ARGV[3])
    return 1
  `;

  /**
   * Удаляет член индекса независимо от его типа: легаси SET мог остаться,
   * если после деплоя не было ни логина, ни ротации.
   *
   * KEYS[1] — индекс, KEYS[2] — refresh-ключ. ARGV[1] — tokenId.
   */
  private static readonly REMOVE_SESSION_SCRIPT = `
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
   *
   * С `enableOfflineQueue: false` команда, отправленная до `ready`, падает
   * вместо ожидания. Не бросает: падение приложения из-за медленного Redis
   * хуже degraded-режима, о котором сообщит health-эндпоинт.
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
    // Hash-tag {userId}: все ключи пользователя в одном слоте Redis Cluster.
    return `refresh_token:{${userId}}:${tokenId}`;
  }

  /**
   * Префикс refresh-ключей пользователя — для построения ключей внутри Lua.
   */
  private refreshPrefix(userId: string): string {
    return `refresh_token:{${userId}}:`;
  }

  /**
   * ZSET-индекс сессий пользователя: `sessions:<userId>`, score = время логина.
   * Заменяет перебор KEYS по всему keyspace (REDIS-01).
   */
  private sessionIndexKey(userId: string): string {
    return `sessions:{${userId}}`;
  }

  /**
   * Регистрирует сессию, вытесняя старейшие сверх лимита (AUTH-15).
   *
   * TTL индекса обновляется до TTL новой сессии: члены не имеют своего TTL,
   * и без этого истёкшие tokenId копились бы вечно.
   *
   * Порядок вытеснения совпадает с порядком истечения — TTL у всех сессий
   * одинаков, поэтому первыми уходят уже мёртвые записи, затем самые старые
   * устройства. Отдельная зачистка протухших членов не нужна.
   *
   * @param ttlSeconds время жизни сессии в секундах
   * @returns tokenId вытесненных сессий — для логирования
   */
  async saveRefreshToken(
    userId: string,
    tokenId: string,
    ttlSeconds: number,
  ): Promise<string[]> {
    const evicted = await this.redisClient.eval(
      RedisService.ADD_SESSION_SCRIPT,
      2,
      this.sessionIndexKey(userId),
      this.refreshKey(userId, tokenId),
      tokenId,
      String(ttlSeconds),
      String(this.maxSessions),
      String(Date.now()),
      this.refreshPrefix(userId),
    );

    return Array.isArray(evicted) ? evicted.map(String) : [];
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
   * Возраст сессии в индексе сохраняется.
   *
   * Lua, а не GETDEL: работает на любом Redis >= 2.6 и позволяет обновить
   * индекс в той же операции.
   *
   * @returns true, если ротация выполнена; false — токен уже использован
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
      String(Date.now()),
    );

    return result === 1;
  }

  /**
   * Инвалидирует одну сессию и убирает её из индекса (logout).
   */
  async invalidateRefreshToken(userId: string, tokenId: string): Promise<void> {
    await this.redisClient.eval(
      RedisService.REMOVE_SESSION_SCRIPT,
      2,
      this.sessionIndexKey(userId),
      this.refreshKey(userId, tokenId),
      tokenId,
    );
  }

  /**
   * Инвалидирует все сессии пользователя.
   *
   * REDIS-01: KEYS блокирует однопоточный Redis на всё время перебора
   * keyspace. Индекс даёт O(M) по сессиям одного юзера.
   *
   * Читает индекс любого типа: легаси SET мог остаться, если после деплоя
   * не было ни одного логина или ротации, которые мигрируют его на месте.
   */
  async invalidateAllUserSessions(userId: string): Promise<void> {
    const index = this.sessionIndexKey(userId);
    const type = await this.redisClient.type(index);

    const tokenIds =
      type === 'zset'
        ? await this.redisClient.zrange(index, 0, '-1')
        : type === 'set'
          ? await this.redisClient.smembers(index)
          : [];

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
    await this.redisClient.set(
      `password_reset:${token}`,
      userId,
      'EX',
      ttlSeconds,
    );
  }

  /**
   * Возвращает userId по токену сброса или null, если токен невалиден.
   */
  async getUserIdByPasswordResetToken(token: string): Promise<string | null> {
    return this.redisClient.get(`password_reset:${token}`);
  }

  /**
   * Удаляет использованный токен сброса, исключая повторное применение.
   */
  async invalidatePasswordResetToken(token: string): Promise<void> {
    await this.redisClient.del(`password_reset:${token}`);
  }
}
