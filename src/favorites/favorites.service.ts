import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { subject } from '@casl/ability';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory, Action } from '../casl/casl-ability.factory';
import { QueryFavoritesDto } from './dto/query-favorites.dto';
import type { CurrentUserData } from '../common/decorators/current-user.decorator';
import { uniqueViolationFields } from '../common/utils/prisma-conflict.util';

@Injectable()
export class FavoritesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
  ) {}

  /**
   * Получение списка всех избранных рецептов текущего пользователя с пагинацией
   */
  async getMyFavorites(user: CurrentUserData, query: QueryFavoritesDto) {
    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Read, 'Favorite')) {
      throw new ForbiddenException(
        'Недостаточно прав для просмотра избранного',
      );
    }

    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.favorite.findMany({
        where: {
          userId: user.id,
          recipe: { isPublished: true },
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          recipe: {
            include: {
              author: {
                select: {
                  id: true,
                  profile: { select: { username: true, avatarUrl: true } },
                },
              },
              categories: { include: { category: true } },
              tags: { include: { tag: true } },
              _count: { select: { favoritedBy: true } },
            },
          },
        },
      }),
      this.prisma.favorite.count({
        where: {
          userId: user.id,
          recipe: { isPublished: true },
        },
      }),
    ]);

    return {
      items: items.map((item) => ({
        addedAt: item.createdAt,
        ...item.recipe,
      })),
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  /**
   * Добавление рецепта в избранное
   */
  async add(recipeId: string, user: CurrentUserData) {
    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Create, 'Favorite')) {
      throw new ForbiddenException(
        'Недостаточно прав для добавления в избранное',
      );
    }

    const recipe = await this.prisma.recipe.findUnique({
      where: { id: recipeId },
      select: { id: true, isPublished: true },
    });

    if (!recipe || !recipe.isPublished) {
      throw new NotFoundException('Опубликованный рецепт не найден');
    }

    const existing = await this.prisma.favorite.findUnique({
      where: {
        userId_recipeId: {
          userId: user.id,
          recipeId,
        },
      },
    });

    if (existing) {
      throw new ConflictException('Рецепт уже находится в избранном');
    }

    try {
      await this.prisma.favorite.create({
        data: { userId: user.id, recipeId },
      });
    } catch (error) {
      // FAV-01: pre-check не атомарен, авторитетен уникальный индекс.
      if (uniqueViolationFields(error)) {
        throw new ConflictException({
          statusCode: 409,
          code: 'P2002',
          message: 'Рецепт уже находится в избранном',
        });
      }
      throw error;
    }

    return { message: 'Рецепт успешно добавлен в избранное', recipeId };
  }

  /**
   * Удаление рецепта из избранного
   */
  async remove(recipeId: string, user: CurrentUserData) {
    const existing = await this.prisma.favorite.findUnique({
      where: {
        userId_recipeId: {
          userId: user.id,
          recipeId,
        },
      },
    });

    if (!existing) {
      throw new NotFoundException('Рецепт не найден в избранном');
    }

    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Delete, subject('Favorite', existing as any))) {
      throw new ForbiddenException('У вас нет прав на удаление этой записи');
    }

    await this.prisma.favorite.delete({
      where: {
        userId_recipeId: {
          userId: user.id,
          recipeId,
        },
      },
    });

    return { message: 'Рецепт удален из избранного', recipeId };
  }

  /**
   * Проверка, находится ли рецепт в избранном у пользователя.
   *
   * FAV-02: фильтр по isPublished согласован с getMyFavorites. Раньше
   * снятый с публикации рецепт давал isFavorite: true, но в списке
   * его не было.
   */
  async checkStatus(recipeId: string, user: CurrentUserData) {
    const favorite = await this.prisma.favorite.findFirst({
      where: {
        userId: user.id,
        recipeId,
        recipe: { isPublished: true },
      },
      select: { recipeId: true },
    });

    return { isFavorite: !!favorite };
  }
}
