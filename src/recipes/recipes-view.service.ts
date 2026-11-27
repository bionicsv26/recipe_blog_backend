import { Injectable, Logger } from '@nestjs/common';
import { RedisService } from '../redis/redis.service';
import { PrismaService } from '../prisma/prisma.service';
import { Cron, CronExpression } from '@nestjs/schedule';

@Injectable()
export class RecipesViewService {
  private readonly logger = new Logger(RecipesViewService.name);
  private readonly HASH_KEY = 'recipe:views:pending';
  private readonly CHUNK_SIZE = 500;

  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * Асинхронный инкремент просмотра с защитой от накрутки (дедупликация на 1 час)
   */
  async incrementView(
    recipeId: string,
    clientIdentifier: string,
  ): Promise<void> {
    const dedupKey = `recipe:viewed:${recipeId}:${clientIdentifier}`;

    // Пытаемся установить ключ на 1 час только если его еще нет (NX)
    const isNewVisit = await this.redis.client.set(
      dedupKey,
      '1',
      'EX',
      3600,
      'NX',
    );

    if (isNewVisit) {
      // Инкрементируем накопленный счетчик в общем хэше
      await this.redis.client.hincrby(this.HASH_KEY, recipeId, 1);
    }
  }

  /**
   * Периодический сброс накопленных просмотров в PostgreSQL раз в 1 минуту.
   *
   * ВНИМАНИЕ: pipeline НЕ атомарен — между HGETALL и DEL другие клиенты
   * успевают сделать HINCRBY, и эти инкременты теряются (VIEW-02, PR10).
   */
  @Cron(CronExpression.EVERY_MINUTE)
  async syncViewsToDatabase(): Promise<void> {
    const pipeline = this.redis.client.pipeline();
    pipeline.hgetall(this.HASH_KEY);
    pipeline.del(this.HASH_KEY);

    const results = await pipeline.exec();
    if (!results || !results[0] || results[0][0]) {
      return;
    }

    const viewsData = results[0][1] as Record<string, string> | null;
    if (!viewsData || Object.keys(viewsData).length === 0) {
      return;
    }

    const entries = Object.entries(viewsData);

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

  private async restoreDeltas(entries: [string, string][]): Promise<void> {
    for (const [recipeId, countStr] of entries) {
      await this.redis.client.hincrby(
        this.HASH_KEY,
        recipeId,
        parseInt(countStr, 10),
      );
    }
  }
}
