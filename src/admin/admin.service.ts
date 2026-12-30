import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminQueryDto } from './dto/admin-query.dto';
import { escapeLike } from '../common/dto/query.schema';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Полночь календарного дня в поясе клиента, выраженная в UTC.
   * Смещение применяется после сдвига даты, а не прибавлением 24 часов:
   * при переходе на летнее время сутки не равны 86400000 мс.
   */
  private dayBoundary(date: string, tzOffset: number, addDays = 0): Date {
    const base = new Date(`${date}T00:00:00.000Z`);
    base.setUTCDate(base.getUTCDate() + addDays);
    return new Date(base.getTime() + tzOffset * 60_000);
  }

  /**
   * Полуоткрытый интервал [начало дня from, начало следующего дня после to):
   * конец диапазона включён целиком, без границы 23:59:59.999.
   */
  private buildCreatedAtFilter(
    createdFrom: string | undefined,
    createdTo: string | undefined,
    tzOffset: number,
  ): Prisma.DateTimeFilter | undefined {
    if (!createdFrom && !createdTo) return undefined;

    return {
      ...(createdFrom && { gte: this.dayBoundary(createdFrom, tzOffset) }),
      ...(createdTo && { lt: this.dayBoundary(createdTo, tzOffset, 1) }),
    };
  }

  private buildRecipeWhere(query: AdminQueryDto): Prisma.RecipeWhereInput {
    const { authorId, createdFrom, createdTo, tzOffset, status } = query;
    const createdAt = this.buildCreatedAtFilter(
      createdFrom,
      createdTo,
      tzOffset,
    );

    return {
      ...(status !== 'all' && { isPublished: status === 'published' }),
      ...(authorId && { authorId }),
      ...(createdAt && { createdAt }),
    };
  }

  /**
   * authorId у отзывов — автор отзыва, а не автор рецепта: DTO общий,
   * смысл поля задаётся сущностью.
   */
  private buildReviewWhere(query: AdminQueryDto): Prisma.ReviewWhereInput {
    const {
      search,
      authorId,
      createdFrom,
      createdTo,
      tzOffset,
      minRating,
      maxRating,
      photos,
      text,
    } = query;
    const term = search ? escapeLike(search) : undefined;
    const createdAt = this.buildCreatedAtFilter(
      createdFrom,
      createdTo,
      tzOffset,
    );

    const hasRating = minRating !== undefined || maxRating !== undefined;
    const rating: Prisma.IntFilter = {
      ...(minRating !== undefined && { gte: minRating }),
      ...(maxRating !== undefined && { lte: maxRating }),
    };

    return {
      ...(authorId && { userId: authorId }),
      ...(createdAt && { createdAt }),
      ...(hasRating && { rating }),
      ...(photos === 'with' && { images: { some: {} } }),
      ...(photos === 'without' && { images: { none: {} } }),
      ...(text === 'with' && { comment: { not: null } }),
      ...(text === 'without' && { comment: null }),
      ...(term && {
        OR: [
          { comment: { contains: term, mode: 'insensitive' } },
          {
            user: {
              profile: { username: { contains: term, mode: 'insensitive' } },
            },
          },
          { recipe: { title: { contains: term, mode: 'insensitive' } } },
        ],
      }),
    };
  }

  async findRecipes(query: AdminQueryDto) {
    const { page, limit } = query;
    const skip = (page - 1) * limit;
    const where = this.buildRecipeWhere(query);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.recipe.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          categories: {
            include: {
              category: { select: { id: true, name: true, slug: true } },
            },
          },
          tags: {
            include: { tag: { select: { id: true, name: true, slug: true } } },
          },
          author: {
            select: {
              id: true,
              role: true,
              profile: { select: { username: true, avatarUrl: true } },
            },
          },
          _count: {
            select: {
              ingredients: true,
              steps: true,
              favoritedBy: true,
              reviews: true,
            },
          },
        },
      }),
      this.prisma.recipe.count({ where }),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }

  /**
   * Авторы для селекта: агрегат по рецептам, а не список всех пользователей —
   * в фильтре не должно быть тех, у кого рецептов нет.
   */
  async findRecipeAuthors() {
    const grouped = await this.prisma.recipe.groupBy({
      by: ['authorId'],
      _count: { _all: true },
      orderBy: { authorId: 'asc' },
    });

    const users = await this.prisma.user.findMany({
      where: { id: { in: grouped.map((row) => row.authorId) } },
      select: {
        id: true,
        role: true,
        profile: { select: { username: true, avatarUrl: true } },
      },
    });

    const counts = new Map(
      grouped.map((row) => [row.authorId, row._count._all]),
    );

    return {
      items: users
        .map((user) => ({
          id: user.id,
          username: user.profile?.username ?? 'Без имени',
          avatarUrl: user.profile?.avatarUrl ?? null,
          role: user.role,
          recipesCount: counts.get(user.id) ?? 0,
        }))
        .sort((a, b) => a.username.localeCompare(b.username, 'ru')),
    };
  }

  async findReviews(query: AdminQueryDto) {
    const { page, limit } = query;
    const skip = (page - 1) * limit;
    const where = this.buildReviewWhere(query);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.review.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          images: { orderBy: { order: 'asc' } },
          user: {
            select: {
              id: true,
              profile: { select: { username: true, avatarUrl: true } },
            },
          },
          recipe: { select: { id: true, title: true, slug: true } },
        },
      }),
      this.prisma.review.count({ where }),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
