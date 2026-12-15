import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  pageField,
  limitField,
  textField,
} from '../../common/dto/query.schema';

export const RecipeSortBy = {
  CREATED_AT: 'createdAt',
  RATING: 'rating',
  POPULAR: 'popular',
  COOK_TIME: 'cookTime',
} as const;

const emptyToUndefined = (val: unknown) => {
  if (typeof val === 'string') {
    const trimmed = val.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  return val;
};

// Express отдаёт строку при одном значении и массив при нескольких
const toArray = (val: unknown): unknown => {
  if (val === undefined || val === null || val === '') return undefined;
  return Array.isArray(val) ? val : [val];
};

export const QueryRecipeSchema = z.object({
  page: pageField,
  limit: limitField(50, 10),

  search: textField(100),
  difficulty: z.preprocess(
    emptyToUndefined,
    z.enum(['EASY', 'MEDIUM', 'HARD']).optional(),
  ),
  authorId: z.preprocess(
    emptyToUndefined,
    z.uuid({ message: 'Invalid author UUID' }).optional(),
  ),
  ingredient: textField(100),
  categorySlug: textField(100),
  tagSlug: textField(100),
  // Мультивыбор: рецепт должен содержать ВСЕ выбранные теги (сужение выборки)
  tagSlugs: z.preprocess(
    toArray,
    z.array(z.string().trim().min(1).max(60)).max(10).optional(),
  ),
  maxTime: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().min(1).max(600).optional(),
  ),

  sortBy: z.preprocess(
    emptyToUndefined,
    z
      .enum(Object.values(RecipeSortBy) as [string, ...string[]])
      .default(RecipeSortBy.CREATED_AT),
  ),
  sortOrder: z.preprocess(
    emptyToUndefined,
    z.enum(['asc', 'desc']).default('desc'),
  ),
});

export class QueryRecipeDto extends createZodDto(QueryRecipeSchema) {}
