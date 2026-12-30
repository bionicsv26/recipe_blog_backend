import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminQueryDto } from './dto/admin-query.dto';
import { escapeLike } from '../common/dto/query.schema';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Календарный день трактуется в UTC. Полуоткрытый интервал [from, to+1)
   * включает конец диапазона целиком, без границы 23:59:59.999.
   */
  private buildCreatedAtFilter(
    createdFrom?: string,
    createdTo?: string,
  ): Prisma.DateTimeFilter | undefined {
    if (!createdFrom && !createdTo) return undefined;

    let createdBefore: Date | undefined;
    if (createdTo) {
      createdBefore = new Date(`${createdTo}T00:00:00.000Z`);
      createdBefore.setUTCDate(createdBefore.getUTCDate() + 1);
    }

    return {
      ...(createdFrom && { gte: new Date(`${createdFrom}T00:00:00.000Z`) }),
      ...(createdBefore && { lt: createdBefore }),
    };
  }

  private buildRecipeWhere(query: AdminQueryDto): Prisma.RecipeWhereInput {
    const { authorId, createdFrom, createdTo, status } = query;
    const createdAt = this.buildCreatedAtFilter(createdFrom, createdTo);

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
    const { search, authorId, createdFrom, createdTo } = query;
    const term = search ? escapeLike(search) : undefined;
    const createdAt = this.buildCreatedAtFilter(createdFrom, createdTo);

    return {
      ...(authorId && { userId: authorId }),
      ...(createdAt && { createdAt }),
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
