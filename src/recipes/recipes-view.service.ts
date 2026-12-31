import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class RecipesViewService {
  private readonly logger = new Logger(RecipesViewService.name);
  private readonly HASH_KEY = 'recipe:views:pending';
  private readonly CHUNK_SIZE = 500;
  private readonly DEDUP_TTL_SECONDS = 3600;
  private isSyncing = false;

  /**
   * VIEW-02: забирает и удаляет хэш одной атомарной операцией.
   * pipeline лишь батчит команды — между HGETALL и DEL другие клиенты
   * успевали сделать HINCRBY, и эти инкременты терялись.
   *
   * KEYS[1] — хэш накопленных просмотров.
   * Возвращает плоский массив [field, value, field, value, ...].
   */
  private static readonly DRAIN_SCRIPT = `
    local data = redis.call('HGETALL', KEYS[1])
    if #data > 0 then
      redis.call('DEL', KEYS[1])
    end
    return data
  `;

  /**
   * VIEW-08: дедупликация и инкремент — одна операция.
   * Раздельные SET NX и HINCRBY теряли просмотр при сбое второй команды:
   * дедуп-ключ оставался, счётчик нет, и повторный визит в течение часа
   * уже не засчитывался.
   *
   * KEYS[1] — дедуп-ключ, KEYS[2] — хэш просмотров.
   * ARGV[1] — TTL дедупликации, ARGV[2] — recipeId.
   */
  private static readonly COUNT_SCRIPT = `
    if redis.call('SET', KEYS[1], '1', 'EX', ARGV[1], 'NX') then
      return redis.call('HINCRBY', KEYS[2], ARGV[2], 1)
    end
    return 0
  `;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Асинхронный инкремент просмотра с защитой от накрутки.
   * Один визит клиента на рецепт засчитывается не чаще раза в час.
   *
   * @param clientIdentifier идентификатор посетителя (IP или userId)
   */
  async incrementView(
    recipeId: string,
    clientIdentifier: string,
  ): Promise<void> {
    const dedupKey = `recipe:viewed:${recipeId}:${clientIdentifier}`;

    await this.redis.client.eval(
      RecipesViewService.COUNT_SCRIPT,
      2,
      dedupKey,
      this.HASH_KEY,
      String(this.DEDUP_TTL_SECONDS),
      recipeId,
    );
  }

  /**
   * Периодический сброс накопленных просмотров в PostgreSQL раз в минуту.
   *
   * VIEW-07: guard от наложения. Корректность обеспечена атомарным drain
   * (VIEW-02) — параллельные запуски забрали бы непересекающиеся дельты.
   * Guard нужен, чтобы при медленной БД запуски не копились и не выедали
   * пул соединений. Действует в рамках процесса, не между репликами.
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async syncViewsToDatabase(): Promise<void> {
    if (this.isSyncing) {
      this.logger.warn('Предыдущая синхронизация ещё идёт, пропуск запуска');
      return;
    }

    this.isSyncing = true;
    try {
      await this.flushPendingViews();
    } catch (error) {
      // Без catch исключение уходит в планировщик как unhandled rejection.
      this.logger.error('Синхронизация просмотров прервана', error);
    } finally {
      this.isSyncing = false;
    }
  }

  /**
   * Забирает накопленные дельты и применяет их к БД чанками.
   * Отделён от cron-обёртки, чтобы guard читался в трёх строках.
   */
  private async flushPendingViews(): Promise<void> {
    const entries = await this.drainPendingViews();
    if (entries.length === 0) {
      return;
    }

    // VIEW-01: удалённые рецепты отбрасываем — иначе P2025 валит всю пачку,
    // дельты возвращаются в Redis и счётчик застревает навсегда.
    let alive: [string, string][] = [];
    try {
      const existing = await this.prisma.recipe.findMany({
        where: { id: { in: entries.map(([id]) => id) } },
        select: { id: true },
      });
      const ids = new Set(existing.map((r) => r.id));
      alive = entries.filter(([id]) => ids.has(id));
    } catch (error) {
      this.logger.error(
        'Не удалось проверить рецепты, возвращаем дельты',
        error,
      );
      await this.restoreDeltas(entries);
      return;
    }

    const dropped = entries.length - alive.length;
    if (dropped > 0) {
      this.logger.warn(`Отброшены дельты ${dropped} удалённых рецептов`);
    }

    // VIEW-06: чанки — одна огромная транзакция блокирует БД и ловит таймаут.
    // Восстанавливаем только упавший чанк, остальные уже записаны.
    for (let i = 0; i < alive.length; i += this.CHUNK_SIZE) {
      const chunk = alive.slice(i, i + this.CHUNK_SIZE);
      try {
        await this.prisma.$transaction(
          chunk.map(([recipeId, countStr]) =>
            this.prisma.recipe.update({
              where: { id: recipeId },
              data: { viewsCount: { increment: parseInt(countStr, 10) } },
            }),
          ),
        );
      } catch (error) {
        this.logger.error(
          'Ошибка синхронизации, возвращаем дельты чанка',
          error,
        );
        await this.restoreDeltas(chunk);
      }
    }

    if (alive.length > 0) {
      this.logger.log(
        `Синхронизированы просмотры для ${alive.length} рецептов`,
      );
    }
  }

  /**
   * Атомарно забирает накопленные дельты и очищает хэш.
   * Возвращает пары [recipeId, count] в виде строк, как их отдаёт Redis.
   */
  private async drainPendingViews(): Promise<[string, string][]> {
    const raw = await this.redis.client.eval(
      RecipesViewService.DRAIN_SCRIPT,
      1,
      this.HASH_KEY,
    );

    if (!Array.isArray(raw) || raw.length === 0) {
      return [];
    }

    const entries: [string, string][] = [];
    for (let i = 0; i < raw.length; i += 2) {
      entries.push([String(raw[i]), String(raw[i + 1])]);
    }

    return entries;
  }

  /**
   * Возвращает дельты в Redis после сбоя записи.
   *
   * HINCRBY аддитивен, поэтому возврат безопасно смешивается с новыми
   * инкрементами, пришедшими за время синхронизации. Перезапись через
   * HSET затёрла бы их.
   *
   * Не бросает: вызывающий цикл должен дойти до остальных чанков.
   * pipeline.exec() не бросает на ошибках команд — их нужно смотреть в результате,
   * иначе дельты теряются молча. Невозвращённое логируется целиком для ручного возврата.
   */
  private async restoreDeltas(entries: [string, string][]): Promise<void> {
    if (entries.length === 0) {
      return;
    }

    try {
      const pipeline = this.redis.client.pipeline();
      for (const [recipeId, countStr] of entries) {
        pipeline.hincrby(this.HASH_KEY, recipeId, parseInt(countStr, 10));
      }

      const results = await pipeline.exec();
      const failed = (results ?? []).filter(([error]) => error !== null);

      if (failed.length > 0) {
        this.logger.error(
          `Не возвращены ${failed.length} дельт из ${entries.length}: ${JSON.stringify(entries)}`,
        );
      }
    } catch (error) {
      this.logger.error(
        `Возврат дельт не удался, потеряны: ${JSON.stringify(entries)}`,
        error,
      );
    }
  }
}
