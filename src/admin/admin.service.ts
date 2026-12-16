import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AdminQueryDto } from './dto/admin-query.dto';

@Injectable()
export class AdminService {
  constructor(private readonly prisma: PrismaService) {}

  async findRecipes(query: AdminQueryDto) {
    const { page, limit } = query;
    const skip = (page - 1) * limit;

    const [items, total] = await this.prisma.$transaction([
      this.prisma.recipe.findMany({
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
      this.prisma.recipe.count(),
    ]);

    return {
      items,
      meta: { total, page, limit, totalPages: Math.ceil(total / limit) },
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
