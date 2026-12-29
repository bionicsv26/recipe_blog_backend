import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory, Action } from '../casl/casl-ability.factory';
import { CreateRecipeDto } from './dto/create-recipe.dto';
import { UpdateRecipeDto } from './dto/update-recipe.dto';
import { QueryRecipeDto, RecipeSortBy } from './dto/query-recipe.dto';
import { CurrentUserData } from '../common/decorators/current-user.decorator';
import { ensureSlug } from '../common/utils/slugify.util';
import { Prisma } from '@prisma/client';
import { subject } from '@casl/ability';
import { escapeLike } from '../common/dto/query.schema';
import { createHash } from 'crypto';

@Injectable()
export class RecipesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
  ) {}

  private static readonly MAX_SLUG_ATTEMPTS = 50;

  /**
   * REC-04: один запрос вместо цикла while — все занятые slug с нужным
   * префиксом забираем разом, свободный суффикс ищем в памяти.
   * REC-02: excludeId исключает саму сущность, иначе косметическая правка
   * заголовка находила свой же slug и добавляла -1.
   * REC-03: принимает tx, чтобы проверка и вставка шли в одной транзакции.
   */
  private async generateUniqueSlug(
    tx: Prisma.TransactionClient,
    title: string,
  ): Promise<string> {
    const base = ensureSlug(title, 'recipe');

    const rows = await tx.recipe.findMany({
      where: {
        slug: { startsWith: base },
      },
      select: { slug: true },
    });

    const taken = new Set(rows.map((row) => row.slug));
    if (!taken.has(base)) return base;

    for (let i = 1; i <= RecipesService.MAX_SLUG_ATTEMPTS; i++) {
      const candidate = `${base}-${i}`;
      if (!taken.has(candidate)) return candidate;
    }

    // Крайний случай: 50 вариантов заняты. Детерминированный хвост
    // вместо бесконечного цикла.
    const digest = createHash('sha256').update(title).digest('hex').slice(0, 6);
    return `${base}-${digest}`;
  }

  /**
   * Создание тегов или получение существующих id.
   *
   * Ключ — normalizedName: slug у тегов сида семантический и из имени
   * не выводится, поэтому поиск по slug терял их и плодил дубли.
   * Право Create Tag проверяется только для отсутствующих тегов.
   */
  private async resolveTagIds(
    tx: Prisma.TransactionClient,
    tagNames: string[],
    user: CurrentUserData,
  ): Promise<string[]> {
    if (!tagNames || tagNames.length === 0) return [];

    const byKey = new Map<string, string>();
    for (const name of tagNames) {
      const key = name.trim().toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, name);
      }
    }

    const keys = [...byKey.keys()];

    const existing = await tx.tag.findMany({
      where: { normalizedName: { in: keys } },
      select: { id: true, normalizedName: true },
    });
    const idByKey = new Map(
      existing.map((tag) => [tag.normalizedName, tag.id]),
    );

    const missing = keys.filter((key) => !idByKey.has(key));

    if (missing.length > 0) {
      const ability = this.caslAbilityFactory.createForUser(user);
      if (ability.cannot(Action.Create, 'Tag')) {
        const list = missing.map((key) => byKey.get(key) ?? key).join(', ');
        throw new ForbiddenException(
          `Недостаточно прав для создания тегов: ${list}`,
        );
      }

      // upsert, а не create: между findMany и записью параллельный запрос
      // мог уже вставить то же нормализованное имя.
      for (const key of missing) {
        const name = byKey.get(key) ?? key;
        const tag = await tx.tag.upsert({
          where: { normalizedName: key },
          create: { name, normalizedName: key, slug: ensureSlug(name, 'tag') },
          update: {},
        });
        idByKey.set(key, tag.id);
      }
    }

    const tagIds: string[] = [];
    for (const key of keys) {
      const id = idByKey.get(key);
      if (id) tagIds.push(id);
    }
    return tagIds;
  }

  /**
   * REC-03: транзакция сужает окно гонки, но не закрывает его — на
   * ReadCommitted два параллельных create могут увидеть один свободный slug.
   * Единственная надёжная защита — уникальность в БД плюс повтор попытки.
   */
  private async withSlugRetry<T>(operation: () => Promise<T>): Promise<T> {
    const maxAttempts = 3;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await operation();
      } catch (error) {
        const target =
          error instanceof Prisma.PrismaClientKnownRequestError
            ? error.meta?.target
            : undefined;

        const isSlugCollision =
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002' &&
          Array.isArray(target) &&
          target.some((field) => field === 'slug');

        if (!isSlugCollision || attempt === maxAttempts) {
          throw error;
        }
      }
    }

    throw new ConflictException('Не удалось подобрать уникальный slug');
  }

  async create(dto: CreateRecipeDto, user: CurrentUserData) {
    const ability = this.caslAbilityFactory.createForUser(user);
    if (!ability.can(Action.Create, 'Recipe')) {
      throw new ForbiddenException(
        'You do not have permission to create recipes',
      );
    }

    // REC-06: проверяем существование категорий
    if (dto.categoryIds && dto.categoryIds.length > 0) {
      const existingCategories = await this.prisma.category.findMany({
        where: { id: { in: dto.categoryIds } },
        select: { id: true },
      });

      if (existingCategories.length !== dto.categoryIds.length) {
        const existingIds = new Set(existingCategories.map((c) => c.id));
        const missing = dto.categoryIds.filter((id) => !existingIds.has(id));
        throw new BadRequestException(
          `Категории не найдены: ${missing.join(', ')}`,
        );
      }
    }

    // REC-03: retry на P2002 по slug — транзакция сужает окно гонки,
    // но не закрывает его на ReadCommitted.
    return this.withSlugRetry(() =>
      this.prisma.$transaction(async (tx) => {
        const slug = await this.generateUniqueSlug(tx, dto.title);
        const tagIds = await this.resolveTagIds(tx, dto.tags, user);

        return tx.recipe.create({
          data: {
            title: dto.title,
            slug,
            description: dto.description,
            coverImageUrl: dto.coverImageUrl,
            prepTime: dto.prepTime,
            cookTime: dto.cookTime,
            totalTime: this.computeTotalTime(dto.prepTime, dto.cookTime),
            servings: dto.servings,
            difficulty: dto.difficulty,
            isPublished: dto.isPublished,
            authorId: user.id,
            ingredients: {
              create: dto.ingredients.map((ing) => ({
                name: ing.name,
                amount: new Prisma.Decimal(ing.amount),
                unit: ing.unit,
                note: ing.note,
                order: ing.order,
              })),
            },
            steps: {
              create: dto.steps.map((st) => ({
                stepNumber: st.stepNumber,
                instruction: st.instruction,
                imageUrl: st.imageUrl,
              })),
            },
            categories: {
              create: dto.categoryIds.map((categoryId) => ({
                categoryId,
              })),
            },
            tags: {
              create: tagIds.map((tagId) => ({
                tagId,
              })),
            },
          },
          include: {
            ingredients: { orderBy: { order: 'asc' } },
            steps: { orderBy: { stepNumber: 'asc' } },
            categories: { include: { category: true } },
            tags: { include: { tag: true } },
            author: {
              select: {
                id: true,
                email: true,
                profile: { select: { username: true, avatarUrl: true } },
              },
            },
          },
        });
      }),
    );
  }

  private buildOrderBy(
    sortBy: string,
    sortOrder: 'asc' | 'desc',
  ): Prisma.RecipeOrderByWithRelationInput[] {
    switch (sortBy) {
      case RecipeSortBy.RATING:
        return [
          { averageRating: sortOrder },
          { ratingsCount: 'desc' }, // при равном рейтинге выше тот, где больше оценок
          { createdAt: 'desc' },
        ];
      case RecipeSortBy.POPULAR:
        // Подпись обещает просмотры; favoritedBy._count давал произвольный
        // порядок, потому что у большинства рецептов закладок нет.
        return [
          { viewsCount: sortOrder },
          { averageRating: 'desc' },
          { createdAt: 'desc' },
        ];
      case RecipeSortBy.COOK_TIME:
        // totalTime = prepTime + cookTime: маринование входит в время блюда.
        return [
          { totalTime: sortOrder },
          { cookTime: sortOrder },
          { createdAt: 'desc' },
        ];
      case RecipeSortBy.CREATED_AT:
      default:
        return [{ createdAt: sortOrder }];
    }
  }

  private computeTotalTime(
    prepTime: number | null | undefined,
    cookTime: number,
  ): number {
    return (prepTime ?? 0) + cookTime;
  }

  async findAll(query: QueryRecipeDto, _currentUser?: CurrentUserData) {
    const {
      page,
      limit,
      search,
      difficulty,
      authorId,
      ingredient,
      categorySlug,
      tagSlug,
      tagSlugs,
      maxTime,
      sortBy,
      sortOrder,
    } = query;
    const skip = (page - 1) * limit;

    const term = search ? escapeLike(search) : undefined;

    const where: Prisma.RecipeWhereInput = {
      isPublished: true,
      ...(difficulty && { difficulty }),
      ...(authorId && { authorId }),
      ...(search && {
        OR: [
          { title: { contains: term, mode: 'insensitive' } },
          { description: { contains: term, mode: 'insensitive' } },
        ],
      }),
      ...(ingredient && {
        ingredients: {
          some: {
            name: { contains: escapeLike(ingredient), mode: 'insensitive' },
          },
        },
      }),
      ...(categorySlug && {
        categories: {
          some: { category: { slug: categorySlug } },
        },
      }),
      ...(tagSlug && {
        tags: {
          some: { tag: { slug: tagSlug } },
        },
      }),
      // tagSlug сохранён для совместимости; объединяем с массивом и дедуплицируем
      ...(() => {
        const slugs = Array.from(
          new Set([...(tagSlug ? [tagSlug] : []), ...(tagSlugs ?? [])]),
        );
        return slugs.length
          ? {
              AND: slugs.map((slug) => ({ tags: { some: { tag: { slug } } } })),
            }
          : {};
      })(),
      ...(maxTime !== undefined && { totalTime: { lte: maxTime } }),
    };

    const orderBy = this.buildOrderBy(sortBy, sortOrder);

    const [items, total] = await this.prisma.$transaction([
      this.prisma.recipe.findMany({
        where,
        skip,
        take: limit,
        orderBy,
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
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findBySlug(slug: string, currentUser?: CurrentUserData) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { slug },
      include: {
        ingredients: { orderBy: { order: 'asc' } },
        steps: { orderBy: { stepNumber: 'asc' } },
        categories: { include: { category: true } },
        tags: { include: { tag: true } },
        images: { orderBy: { order: 'asc' } },
        author: {
          select: {
            id: true,
            profile: { select: { username: true, avatarUrl: true, bio: true } },
            _count: { select: { recipes: { where: { isPublished: true } } } },
          },
        },
      },
    });

    if (!recipe) {
      throw new NotFoundException(`Recipe with slug "${slug}" not found`);
    }

    if (!recipe.isPublished) {
      const ability = currentUser
        ? this.caslAbilityFactory.createForUser(currentUser)
        : null;

      // 404, а не 403: 403 выдавал бы существование чужого черновика
      // и позволял перебором slug находить неопубликованные рецепты.
      if (!ability || !ability.can(Action.Read, subject('Recipe', recipe))) {
        throw new NotFoundException(`Recipe with slug "${slug}" not found`);
      }
    }

    // _count — внутренняя форма Prisma, в контракт уходит плоский recipesCount.
    const { _count, ...author } = recipe.author;
    return {
      ...recipe,
      author: { ...author, recipesCount: _count.recipes },
    };
  }

  async update(id: string, dto: UpdateRecipeDto, user: CurrentUserData) {
    const recipe = await this.prisma.recipe.findUnique({
      where: { id },
    });

    if (!recipe) {
      throw new NotFoundException(`Recipe with ID "${id}" not found`);
    }

    const ability = this.caslAbilityFactory.createForUser(user);
    if (!ability.can(Action.Update, subject('Recipe', recipe))) {
      throw new ForbiddenException('You are not allowed to edit this recipe');
    }

    // REC-06: проверяем существование категорий
    if (dto.categoryIds && dto.categoryIds.length > 0) {
      const existingCategories = await this.prisma.category.findMany({
        where: { id: { in: dto.categoryIds } },
        select: { id: true },
      });

      if (existingCategories.length !== dto.categoryIds.length) {
        const existingIds = new Set(existingCategories.map((c) => c.id));
        const missing = dto.categoryIds.filter((id) => !existingIds.has(id));
        throw new BadRequestException(
          `Категории не найдены: ${missing.join(', ')}`,
        );
      }
    }

    return this.prisma.$transaction(async (tx) => {
      // Обновление ингредиентов
      if (dto.ingredients) {
        await tx.recipeIngredient.deleteMany({ where: { recipeId: id } });
        await tx.recipeIngredient.createMany({
          data: dto.ingredients.map((ing) => ({
            recipeId: id,
            name: ing.name,
            amount: new Prisma.Decimal(ing.amount),
            unit: ing.unit,
            note: ing.note,
            order: ing.order,
          })),
        });
      }

      // Обновление шагов
      if (dto.steps) {
        await tx.recipeStep.deleteMany({ where: { recipeId: id } });
        await tx.recipeStep.createMany({
          data: dto.steps.map((st) => ({
            recipeId: id,
            stepNumber: st.stepNumber,
            instruction: st.instruction,
            imageUrl: st.imageUrl,
          })),
        });
      }

      // Обновление категорий
      if (dto.categoryIds) {
        await tx.recipeCategory.deleteMany({ where: { recipeId: id } });
        if (dto.categoryIds.length > 0) {
          await tx.recipeCategory.createMany({
            data: dto.categoryIds.map((categoryId) => ({
              recipeId: id,
              categoryId,
            })),
          });
        }
      }

      // Обновление тегов
      if (dto.tags) {
        const tagIds = await this.resolveTagIds(tx, dto.tags, user);
        await tx.recipeTag.deleteMany({ where: { recipeId: id } });
        if (tagIds.length > 0) {
          await tx.recipeTag.createMany({
            data: tagIds.map((tagId) => ({
              recipeId: id,
              tagId,
            })),
          });
        }
      }

      const nextPrepTime =
        dto.prepTime !== undefined ? dto.prepTime : recipe.prepTime;
      const nextCookTime =
        dto.cookTime !== undefined ? dto.cookTime : recipe.cookTime;
      const nextTotalTime = (nextPrepTime ?? 0) + nextCookTime;

      // REC-02: slug не регенерируется при update — URL стабилен.
      return tx.recipe.update({
        where: { id },
        data: {
          title: dto.title,
          description: dto.description,
          coverImageUrl: dto.coverImageUrl,
          prepTime: dto.prepTime,
          cookTime: dto.cookTime,
          totalTime: nextTotalTime,
          servings: dto.servings,
          difficulty: dto.difficulty,
          isPublished: dto.isPublished,
        },
        include: {
          ingredients: { orderBy: { order: 'asc' } },
          steps: { orderBy: { stepNumber: 'asc' } },
          categories: { include: { category: true } },
          tags: { include: { tag: true } },
          author: {
            select: {
              id: true,
              email: true,
              profile: { select: { username: true, avatarUrl: true } },
            },
          },
        },
      });
    });
  }

  async remove(
    id: string,
    user: CurrentUserData,
  ): Promise<{ message: string }> {
    const recipe = await this.prisma.recipe.findUnique({ where: { id } });

    if (!recipe) {
      throw new NotFoundException(`Recipe with ID "${id}" not found`);
    }

    const ability = this.caslAbilityFactory.createForUser(user);
    if (!ability.can(Action.Delete, subject('Recipe', recipe))) {
      throw new ForbiddenException('You are not allowed to delete this recipe');
    }

    await this.prisma.recipe.delete({ where: { id } });
    return { message: 'Recipe deleted successfully' };
  }

  async findMyRecipes(user: CurrentUserData) {
    return this.prisma.recipe.findMany({
      where: { authorId: user.id },
      orderBy: { createdAt: 'desc' },
      include: {
        categories: { include: { category: true } },
        tags: { include: { tag: true } },
        _count: { select: { ingredients: true, steps: true } },
      },
    });
  }

  async findSimilar(recipeId: string, limit = 4) {
    const currentRecipe = await this.prisma.recipe.findUnique({
      where: { id: recipeId },
      select: {
        id: true,
        isPublished: true,
        categories: { select: { categoryId: true } },
        tags: { select: { tagId: true } },
      },
    });

    if (!currentRecipe || !currentRecipe.isPublished) {
      throw new NotFoundException('Рецепт не найден');
    }

    const categoryIds = currentRecipe.categories.map((c) => c.categoryId);
    const tagIds = currentRecipe.tags.map((t) => t.tagId);

    return this.prisma.recipe.findMany({
      where: {
        id: { not: recipeId },
        isPublished: true,
        OR: [
          { categories: { some: { categoryId: { in: categoryIds } } } },
          { tags: { some: { tagId: { in: tagIds } } } },
        ],
      },
      take: limit,
      orderBy: [
        { averageRating: 'desc' },
        { ratingsCount: 'desc' },
        { createdAt: 'desc' },
      ],
      select: {
        id: true,
        title: true,
        slug: true,
        description: true,
        coverImageUrl: true,
        cookTime: true,
        difficulty: true,
        averageRating: true,
        ratingsCount: true,
        author: {
          select: {
            id: true,
            profile: { select: { username: true, avatarUrl: true } },
          },
        },
        categories: {
          include: {
            category: { select: { id: true, name: true, slug: true } },
          },
        },
        tags: {
          include: { tag: { select: { id: true, name: true, slug: true } } },
        },
      },
    });
  }
}
