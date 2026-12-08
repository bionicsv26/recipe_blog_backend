import {
  ConflictException,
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
import { uniqueViolationFields } from '../common/utils/prisma-conflict.util';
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
   * TAG-11: сортировка и счётчик по опубликованным рецептам — иначе
   * черновики влияли на порядок популярности в публичном списке.
   */
  async findPopular(limit = 10) {
    return this.prisma.tag.findMany({
      take: limit,
      orderBy: {
        recipes: { _count: 'desc' },
      },
      include: {
        _count: {
          select: { recipes: { where: { recipe: { isPublished: true } } } },
        },
      },
    });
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
    const existing = await this.prisma.tag.findFirst({
      where: { OR: [{ name: dto.name }, { slug }] },
    });

    if (existing) {
      throw new ConflictException(
        'Тег с таким названием или slug уже существует',
      );
    }

    try {
      return await this.prisma.tag.create({
        data: { name: dto.name, slug },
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
    if (ability.cannot(Action.Update, subject('Tag', tag as any))) {
      throw new ForbiddenException('Недостаточно прав для редактирования тега');
    }

    let slug = tag.slug;
    if (dto.name && dto.name !== tag.name) {
      slug = ensureSlug(dto.name, 'tag');
    }

    try {
      return await this.prisma.tag.update({
        where: { id },
        data: { ...dto, slug },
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
    if (ability.cannot(Action.Delete, subject('Tag', tag as any))) {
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
      return new ConflictException({
        statusCode: 409,
        code: 'P2002',
        message: fields.includes('slug')
          ? 'Тег с таким slug уже существует'
          : 'Тег с таким названием уже существует',
      });
    }

    return error instanceof Error ? error : new Error(String(error));
  }
}
