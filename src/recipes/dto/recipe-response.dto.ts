import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

/**
 * Decimal(3,2) и Decimal(10,2) сериализуются в JSON строкой ("5", "200.00").
 * Описываем фактический контракт. При переходе на нормализацию в число
 * заменить DecimalString на z.number() и перегенерировать типы.
 */
const DecimalString = z.string().meta({
  description: 'Десятичное значение в виде строки (Prisma Decimal)',
  example: '4.5',
});

export const AuthorProfileSchema = z.object({
  id: z.string().uuid(),
  profile: z
    .object({
      username: z.string(),
      avatarUrl: z.string().nullable(),
    })
    .nullable(),
});

export const CategoryRefSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  slug: z.string(),
});

export const TagRefSchema = CategoryRefSchema;

/** Связь recipe↔category приходит join-объектом, а не плоской категорией. */
export const RecipeCategoryLinkSchema = z.object({
  category: CategoryRefSchema,
});

export const RecipeTagLinkSchema = z.object({
  tag: TagRefSchema,
});

export const RecipeCountSchema = z.object({
  ingredients: z.number().int(),
  steps: z.number().int(),
  favoritedBy: z.number().int(),
  reviews: z.number().int(),
});

export const RecipeSummarySchema = z.object({
  id: z.string().uuid(),
  title: z.string(),
  slug: z.string(),
  description: z.string().nullable(),
  coverImageUrl: z.string().nullable(),
  prepTime: z.number().int().nullable(),
  cookTime: z.number().int(),
  servings: z.number().int(),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD']),
  isPublished: z.boolean(),
  averageRating: DecimalString,
  ratingsCount: z.number().int(),
  viewsCount: z.number().int(),
  authorId: z.string().uuid(),
  createdAt: z.string().meta({ format: 'date-time' }),
  updatedAt: z.string().meta({ format: 'date-time' }),
  author: AuthorProfileSchema,
  categories: z.array(RecipeCategoryLinkSchema),
  tags: z.array(RecipeTagLinkSchema),
  _count: RecipeCountSchema,
});

export const RecipeIngredientSchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  amount: DecimalString,
  unit: z.string(),
  note: z.string().nullable(),
  order: z.number().int(),
});

export const RecipeStepSchema = z.object({
  id: z.string().uuid(),
  stepNumber: z.number().int(),
  instruction: z.string(),
  imageUrl: z.string().nullable(),
});

export const RecipeImageSchema = z.object({
  id: z.string().uuid(),
  url: z.string(),
  caption: z.string().nullable(),
  order: z.number().int(),
});

export const RecipeDetailSchema = RecipeSummarySchema.extend({
  ingredients: z.array(RecipeIngredientSchema),
  steps: z.array(RecipeStepSchema),
  images: z.array(RecipeImageSchema),
});

export const PaginationMetaSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  limit: z.number().int(),
  totalPages: z.number().int(),
});

export const RecipeListResponseSchema = z.object({
  items: z.array(RecipeSummarySchema),
  meta: PaginationMetaSchema,
});

/** Полная категория — приходит в /recipes/my через include: { category: true } */
export const CategoryFullSchema = CategoryRefSchema.extend({
  description: z.string().nullable(),
  imageUrl: z.string().nullable(),
  order: z.number().int(),
  createdAt: z.string().meta({ format: 'date-time' }),
  updatedAt: z.string().meta({ format: 'date-time' }),
});

export const TagFullSchema = TagRefSchema.extend({
  createdAt: z.string().meta({ format: 'date-time' }),
});

/**
 * Элемент /recipes/my.
 *
 * Отличается от RecipeSummary: нет author (это свои рецепты),
 * _count содержит только ingredients и steps, справочники полные.
 */
export const MyRecipeSchema = RecipeSummarySchema.omit({
  author: true,
  _count: true,
}).extend({
  categories: z.array(z.object({ category: CategoryFullSchema })),
  tags: z.array(z.object({ tag: TagFullSchema })),
  _count: z.object({
    ingredients: z.number().int(),
    steps: z.number().int(),
  }),
});

/**
 * Элемент /recipes/:id/similar — урезанный select сервиса.
 */
export const SimilarRecipeSchema = RecipeSummarySchema.pick({
  id: true,
  title: true,
  slug: true,
  description: true,
  coverImageUrl: true,
  cookTime: true,
  difficulty: true,
  averageRating: true,
  ratingsCount: true,
  author: true,
}).extend({
  categories: z.array(RecipeCategoryLinkSchema),
  tags: z.array(RecipeTagLinkSchema),
});

export class RecipeSummaryResponseDto extends createZodDto(
  RecipeSummarySchema,
) {}
export class RecipeDetailResponseDto extends createZodDto(RecipeDetailSchema) {}
export class RecipeListResponseDto extends createZodDto(
  RecipeListResponseSchema,
) {}
export class CategoryResponseDto extends createZodDto(CategoryRefSchema) {}
export class TagResponseDto extends createZodDto(TagRefSchema) {}

export class MyRecipeResponseDto extends createZodDto(MyRecipeSchema) {}
export class SimilarRecipeResponseDto extends createZodDto(
  SimilarRecipeSchema,
) {}
