import {
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { subject } from '@casl/ability';
import { PrismaService } from '../prisma/prisma.service';
import { CaslAbilityFactory, Action } from '../casl/casl-ability.factory';
import { QueryTagsDto } from './dto/query-tags.dto';
import { CreateTagDto } from './dto/create-tag.dto';
import { UpdateTagDto } from './dto/update-tag.dto';
import { ensureSlug } from '../common/utils/slugify.util';
import { escapeLike } from '../common/dto/query.schema';
import {
  conflict,
  uniqueViolationFields,
} from '../common/utils/prisma-conflict.util';
import type { CurrentUserData } from '../common/decorators/current-user.decorator';

@Injectable()
export class TagsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
  ) {}

  /**
   * Поиск и автодополнение тегов.
   *
   * TAG-10: search экранируется — иначе `%` и `_` работают как LIKE-шаблоны
   * и запрос «50%» матчит всё.
   * TAG-11: считаются только опубликованные рецепты, как в категориях.
   * Прежний счётчик включал черновики и раскрывал их существование.
   */
  async findAll(query: QueryTagsDto) {
    const { search, limit } = query;

    return this.prisma.tag.findMany({
      where: search
        ? {
            name: { contains: escapeLike(search), mode: 'insensitive' },
          }
        : undefined,
      take: limit,
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: { recipes: { where: { recipe: { isPublished: true } } } },
        },
      },
    });
  }

  /**
   * Наиболее популярные теги.
   *
   * TAG-11: и порядок, и счётчик — только по опубликованным рецептам.
   * orderBy по _count связи фильтровать нельзя, поэтому сортируем
   * по тому же счётчику, что уходит клиенту.
   */
  async findPopular(limit = 10) {
    const tags = await this.prisma.tag.findMany({
      where: { recipes: { some: { recipe: { isPublished: true } } } },
      include: {
        _count: {
          select: { recipes: { where: { recipe: { isPublished: true } } } },
        },
      },
    });

    return tags
      .sort(
        (a, b) =>
          b._count.recipes - a._count.recipes ||
          a.name.localeCompare(b.name, 'ru'),
      )
      .slice(0, limit);
  }

  /**
   * Создаёт тег.
   *
   * @throws ForbiddenException если нет права на создание тегов
   * @throws ConflictException если название или slug уже заняты
   */
  async create(dto: CreateTagDto, user: CurrentUserData) {
    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Create, 'Tag')) {
      throw new ForbiddenException('Недостаточно прав для создания тегов');
    }

    const slug = ensureSlug(dto.name, 'tag');
    const normalizedName = dto.name.trim().toLowerCase();

    const existing = await this.prisma.tag.findFirst({
      where: { OR: [{ normalizedName }, { slug }] },
    });

    if (existing) {
      throw conflict('Тег с таким названием или slug уже существует');
    }

    try {
      return await this.prisma.tag.create({
        data: { name: dto.name, normalizedName, slug },
      });
    } catch (error) {
      throw this.mapConflict(error);
    }
  }

  /**
   * Обновляет тег. Slug пересчитывается при смене названия.
   *
   * @throws NotFoundException если тег не найден
   * @throws ForbiddenException если нет права на редактирование
   * @throws ConflictException если новое название или slug заняты
   */
  async update(id: string, dto: UpdateTagDto, user: CurrentUserData) {
    const tag = await this.prisma.tag.findUnique({ where: { id } });
    if (!tag) {
      throw new NotFoundException(`Тег с ID "${id}" не найден`);
    }

    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Update, subject('Tag', tag))) {
      throw new ForbiddenException('Недостаточно прав для редактирования тега');
    }

    try {
      return await this.prisma.tag.update({
        where: { id },
        // TAG-04: slug не пересчитывается — стабильность URL фильтра по тегу.
        data: { ...dto },
      });
    } catch (error) {
      throw this.mapConflict(error);
    }
  }

  /**
   * Удаляет тег. Привязки к рецептам уходят каскадом (onDelete в схеме).
   *
   * @throws NotFoundException если тег не найден
   * @throws ForbiddenException если нет права на удаление
   */
  async remove(id: string, user: CurrentUserData) {
    const tag = await this.prisma.tag.findUnique({ where: { id } });
    if (!tag) {
      throw new NotFoundException(`Тег с ID "${id}" не найден`);
    }

    const ability = this.caslAbilityFactory.createForUser(user);
    if (ability.cannot(Action.Delete, subject('Tag', tag))) {
      throw new ForbiddenException('Недостаточно прав для удаления тега');
    }

    await this.prisma.tag.delete({ where: { id } });
    return { message: 'Тег успешно удален' };
  }

  /**
   * TAG-12: pre-check не атомарен, авторитетен уникальный индекс.
   * P2002 переводится в осмысленное 409 с сохранением `code` — конверт
   * ошибки должен быть однородным с тем, что отдаёт глобальный фильтр.
   */
  private mapConflict(error: unknown): Error {
    const fields = uniqueViolationFields(error);
    if (fields) {
      return conflict(
        fields.includes('slug')
          ? 'Тег с таким slug уже существует'
          : 'Тег с таким названием уже существует',
      );
    }

    return error instanceof Error ? error : new Error(String(error));
  }
}
