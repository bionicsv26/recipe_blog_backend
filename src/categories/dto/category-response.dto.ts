import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const CategorySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  imageUrl: z.string().nullable(),
  order: z.number().int(),
  createdAt: z.string().meta({ format: 'date-time' }),
  updatedAt: z.string().meta({ format: 'date-time' }),
});

export const CategoryWithCountSchema = CategorySchema.extend({
  _count: z.object({ recipes: z.number().int() }),
});

export class CategoryResponseDto extends createZodDto(CategorySchema) {}
export class CategoryWithCountResponseDto extends createZodDto(
  CategoryWithCountSchema,
) {}
