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
