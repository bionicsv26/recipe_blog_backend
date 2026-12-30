import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AdminQueryDto } from './dto/admin-query.dto';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Один источник условий для findMany и count: раньше count шёл без where,
   * и total расходился бы с длиной отфильтрованного списка.
   */
  private buildRecipeWhere(query: AdminQueryDto): Prisma.RecipeWhereInput {
    const { authorId, createdFrom, createdTo, status } = query;

    let createdBefore: Date | undefined;
    if (createdTo) {
      // Полуоткрытый интервал: конец дня включительно, без границы 23:59:59.999.
      createdBefore = new Date(`${createdTo}T00:00:00.000Z`);
      createdBefore.setUTCDate(createdBefore.getUTCDate() + 1);
    }

    return {
      ...(status !== 'all' && { isPublished: status === 'published' }),
      ...(authorId && { authorId }),
      ...((createdFrom || createdBefore) && {
        createdAt: {
          ...(createdFrom && { gte: new Date(`${createdFrom}T00:00:00.000Z`) }),
          ...(createdBefore && { lt: createdBefore }),
        },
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

    const [items, total] = await this.prisma.$transaction([
      this.prisma.review.findMany({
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
      this.prisma.review.count(),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
    };
  }
}
