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
  private readonly redisClient: Redis; // переименовали для внутреннего использования
  private readonly logger = new Logger(RedisService.name);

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
   * Публичный геттер для прямого доступа к экземпляру Redis через `this.redis.client`
   */
  get client(): Redis {
    return this.redisClient;
  }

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

  async onModuleDestroy(): Promise<void> {
    this.logger.log('Закрываем соединение с Redis...');
    await this.client.quit();
  }

  // --- Методы для Refresh Token & Sessions ---

  private refreshKey(userId: string, tokenId: string): string {
    return `refresh_token:${userId}:${tokenId}`;
  }

  private sessionIndexKey(userId: string): string {
    return `sessions:${userId}`;
  }

  /**
   * Сохраняет tokenId для пользователя с временем жизни TTL (в секундах)
   * Формат ключа: refresh_token:<userId>:<tokenId>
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
      // TTL индекса = TTL самой свежей сессии. Все члены не могут жить
      // дольше индекса, поэтому истёкшие id не копятся вечно.
      .expire(index, ttlSeconds)
      .exec();
  }

  /**
   * Проверяет, валиден ли данный tokenId
   */
  async isRefreshTokenValid(userId: string, tokenId: string): Promise<boolean> {
    const result = await this.redisClient.get(this.refreshKey(userId, tokenId));
    return result === 'valid';
  }

  /**
   * Инвалидирует конкретную сессию (например, при логауте)
   */
  async invalidateRefreshToken(userId: string, tokenId: string): Promise<void> {
    await this.redisClient
      .multi()
      .del(this.refreshKey(userId, tokenId))
      .srem(this.sessionIndexKey(userId), tokenId)
      .exec();
  }

  /**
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

  // Сохранение токена сброса (TTL обычно 15 минут / 900 сек)
  async savePasswordResetToken(
    userId: string,
    token: string,
    ttlSeconds = 900,
  ): Promise<void> {
    const key = `password_reset:${token}`;
    await this.redisClient.set(key, userId, 'EX', ttlSeconds);
  }

  // Получение userId по токену сброса
  async getUserIdByPasswordResetToken(token: string): Promise<string | null> {
    const key = `password_reset:${token}`;
    return this.redisClient.get(key);
  }

  // Удаление токена после успешного сброса
  async invalidatePasswordResetToken(token: string): Promise<void> {
    const key = `password_reset:${token}`;
    await this.redisClient.del(key);
  }
}
