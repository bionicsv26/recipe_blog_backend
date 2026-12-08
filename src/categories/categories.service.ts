import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import {
  CreateCategoryDto,
  UpdateCategoryDto,
} from './dto/create-category.dto';
import { ensureSlug } from '../common/utils/slugify.util';
import { uniqueViolationFields } from '../common/utils/prisma-conflict.util';

@Injectable()
export class CategoriesService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll() {
    return this.prisma.category.findMany({
      orderBy: { order: 'asc' },
      include: {
        _count: {
          select: {
            recipes: {
              where: { recipe: { isPublished: true } },
            },
          },
        },
      },
    });
  }

  async findBySlug(slug: string) {
    const category = await this.prisma.category.findUnique({
      where: { slug },
      include: {
        _count: {
          select: {
            recipes: {
              where: { recipe: { isPublished: true } },
            },
          },
        },
      },
    });

    if (!category) {
      throw new NotFoundException(`Категория "${slug}" не найдена`);
    }

    return category;
  }

  async create(dto: CreateCategoryDto) {
    const slug = ensureSlug(dto.name, 'category');
    const existing = await this.prisma.category.findFirst({
      where: { OR: [{ name: dto.name }, { slug }] },
    });

    if (existing) {
      throw new ConflictException(
        'Категория с таким названием или slug уже существует',
      );
    }

    try {
      return await this.prisma.category.create({
        data: {
          name: dto.name,
          slug,
          description: dto.description,
          imageUrl: dto.imageUrl,
          order: dto.order,
        },
      });
    } catch (error) {
      throw this.mapConflict(error);
    }
  }

  async update(id: string, dto: UpdateCategoryDto) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) {
      throw new NotFoundException(`Категория с ID "${id}" не найдена`);
    }

    let slug = category.slug;
    if (dto.name && dto.name !== category.name) {
      slug = ensureSlug(dto.name, 'category');
    }

    try {
      return await this.prisma.category.update({
        where: { id },
        data: { ...dto, slug },
      });
    } catch (error) {
      throw this.mapConflict(error);
    }
  }

  /**
   * CAT-06: коллизия slug при переименовании раньше давала generic 409.
   * Pre-check в create не покрывает update и не атомарен.
   */
  private mapConflict(error: unknown): Error {
    const fields = uniqueViolationFields(error);
    if (fields) {
      return new ConflictException({
        statusCode: 409,
        code: 'P2002',
        message: fields.includes('slug')
          ? 'Категория с таким slug уже существует'
          : 'Категория с таким названием уже существует',
      });
    }

    return error instanceof Error ? error : new Error(String(error));
  }

  async remove(id: string) {
    const category = await this.prisma.category.findUnique({ where: { id } });
    if (!category) {
      throw new NotFoundException(`Категория с ID "${id}" не найдена`);
    }

    await this.prisma.category.delete({ where: { id } });
    return { message: 'Категория успешно удалена' };
  }
}
