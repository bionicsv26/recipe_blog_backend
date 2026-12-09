import { randomUUID } from 'crypto';
import { Injectable, Logger } from '@nestjs/common';
import { ThrottlerStorage } from '@nestjs/throttler';
import type { ThrottlerStorageRecord } from '@nestjs/throttler/dist/throttler-storage-record.interface';
import { RedisService } from '../redis/redis.service';

/**
 * THROTTLE-02: скользящее окно на ZSET.
 *
 * Дефолтное in-memory хранилище throttler уменьшает счётчик отдельно для
 * каждого hit через ttl после него — это скользящее окно, не фиксированное.
 * INCR + PEXPIRE дал бы фиксированное и позволял 2×limit подряд на стыке
 * окон. ZSET с score = timestamp воспроизводит исходную семантику.
 *
 * KEYS[1] — ZSET окна, KEYS[2] — ключ блокировки.
 * ARGV[1] — now (мс), ARGV[2] — ttl (мс), ARGV[3] — limit,
 * ARGV[4] — blockDuration (мс), ARGV[5] — уникальный член.
 *
 * Возвращает {hits, остаток окна мс, остаток блокировки мс (-1 если нет)}.
 * Остаток окна считается по старейшему hit — моменту, когда освободится
 * первый слот, а не когда обнулится весь счётчик.
 */
const INCREMENT_SCRIPT = `
  local now = tonumber(ARGV[1])
  local ttl = tonumber(ARGV[2])

  local blockTtl = redis.call('PTTL', KEYS[2])
  if blockTtl > 0 then
    return {redis.call('ZCARD', KEYS[1]), redis.call('PTTL', KEYS[1]), blockTtl}
  end

  redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, now - ttl)
  redis.call('ZADD', KEYS[1], now, ARGV[5])
  redis.call('PEXPIRE', KEYS[1], ttl)

  local hits = redis.call('ZCARD', KEYS[1])
  local windowLeft = ttl
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  if #oldest == 2 then
    windowLeft = tonumber(oldest[2]) + ttl - now
  end

  if hits > tonumber(ARGV[3]) and tonumber(ARGV[4]) > 0 then
    redis.call('SET', KEYS[2], '1', 'PX', ARGV[4])
    return {hits, windowLeft, tonumber(ARGV[4])}
  end

  return {hits, windowLeft, -1}
`;

@Injectable()
export class RedisThrottlerStorage implements ThrottlerStorage {
  private readonly logger = new Logger(RedisThrottlerStorage.name);
  private lastWarnAt = 0;

  constructor(private readonly redis: RedisService) {}

  /**
   * Учитывает запрос и возвращает состояние окна.
   *
   * При недоступном Redis — fail-open: пропускаем запрос. Иначе Redis стал бы
   * единственной точкой отказа для всех ручек, включая публичные. Защита
   * возвращается вместе с Redis; событие логируется не чаще раза в 30 с.
   *
   * @param ttl длительность окна в миллисекундах
   * @param blockDuration длительность блокировки при превышении, мс
   */
  async increment(
    key: string,
    ttl: number,
    limit: number,
    blockDuration: number,
    throttlerName: string,
  ): Promise<ThrottlerStorageRecord> {
    // Hash-tag {key}: счётчик и блокировка обязаны лежать в одном слоте.
    const counterKey = `throttle:${throttlerName}:{${key}}`;
    const blockKey = `${counterKey}:block`;

    try {
      const raw = await this.redis.client.eval(
        INCREMENT_SCRIPT,
        2,
        counterKey,
        blockKey,
        String(Date.now()),
        String(ttl),
        String(limit),
        String(blockDuration),
        randomUUID(),
      );

      const [hits, windowMs, blockMs] = raw as [number, number, number];

      return {
        totalHits: hits,
        timeToExpire: Math.ceil(Math.max(windowMs, 0) / 1000),
        isBlocked: blockMs > 0,
        timeToBlockExpire: Math.ceil(Math.max(blockMs, 0) / 1000),
      };
    } catch (error) {
      this.warnOnce(error);
      return {
        totalHits: 0,
        timeToExpire: 0,
        isBlocked: false,
        timeToBlockExpire: 0,
      };
    }
  }

  /**
   * Логирует отказ Redis не чаще раза в 30 секунд — иначе флуд на каждый запрос.
   */
  private warnOnce(error: unknown): void {
    const now = Date.now();
    if (now - this.lastWarnAt < 30_000) return;

    this.lastWarnAt = now;
    this.logger.warn(
      'Throttler: Redis недоступен, rate-limit пропущен (fail-open)',
      error instanceof Error ? error.message : String(error),
    );
  }
}
