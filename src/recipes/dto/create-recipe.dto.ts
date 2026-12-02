import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';

export const RecipeIngredientInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { message: 'Название ингредиента обязательно' })
    .max(100, { message: 'Слишком длинное название' }),
  amount: z
    .number({ message: 'Количество должно быть положительным числом' })
    .positive({ message: 'Количество должно быть больше 0' })
    .max(999999.99, { message: 'Слишком большое число' })
    .multipleOf(0.01, { message: 'Максимум 2 знака после запятой' }),
  unit: z
    .string()
    .trim()
    .min(1, { message: 'Укажите единицу измерения (г, мл, шт и т.д.)' })
    .max(20),
  note: z.string().trim().max(100).optional(),
  order: z.number().int().nonnegative().max(1000).default(0),
});

export const RecipeStepInputSchema = z.object({
  stepNumber: z
    .number({ message: 'Номер шага должен быть числом' })
    .int({ message: 'Номер шага должен быть целым числом' })
    .positive({ message: 'Номер шага должен быть >= 1' })
    .max(100, { message: 'Максимум 100 шагов' }),
  instruction: z
    .string()
    .trim()
    .min(5, {
      message: 'Инструкция к шагу должна содержать минимум 5 символов',
    })
    .max(2000, { message: 'Превышен лимит описания шага' }),
  imageUrl: z
    .url({ message: 'Некорректный URL изображения шага' })
    .optional()
    .nullable(),
});

/**
 * REC-34: базовые поля БЕЗ дефолтов.
 * В Zod 4 `.partial()` не снимает `.default()` — поле уже принимает undefined,
 * поэтому `.optional()` его не оборачивает и дефолт продолжает применяться.
 * Из-за этого любой PATCH сбрасывал isPublished/servings/difficulty/связи.
 * Дефолты навешиваются только в CreateRecipeSchema.
 */
export const RecipeFields = z.object({
  title: z
    .string()
    .trim()
    .min(3, { message: 'Название рецепта должно содержать минимум 3 символа' })
    .max(150, { message: 'Название рецепта не может превышать 150 символов' }),
  description: z
    .string()
    .trim()
    .max(500, { message: 'Описание не может превышать 500 символов' })
    .optional()
    .nullable(),
  coverImageUrl: z
    .url({ message: 'Некорректный URL обложки' })
    .optional()
    .nullable(),
  prepTime: z
    .number()
    .int()
    .nonnegative({ message: 'Время подготовки не может быть отрицательным' })
    .max(10080, { message: 'Максимум 7 дней (10080 минут)' })
    .optional()
    .nullable(),
  cookTime: z
    .number({ message: 'Время приготовления обязательно и должно быть числом' })
    .int()
    .positive({ message: 'Время приготовления должно быть больше 0' })
    .max(10080, { message: 'Максимум 7 дней (10080 минут)' }),
  servings: z
    .number()
    .int()
    .positive({ message: 'Количество порций должно быть не менее 1' })
    .max(1000, { message: 'Максимум 1000 порций' }),
  difficulty: z.enum(['EASY', 'MEDIUM', 'HARD'] as const, {
    message: 'Сложность должна быть: EASY, MEDIUM или HARD',
  }),
  isPublished: z.boolean(),
  ingredients: z
    .array(RecipeIngredientInputSchema)
    .min(1, { message: 'Рецепт должен содержать хотя бы один ингредиент' })
    .max(100, { message: 'Максимум 100 ингредиентов' })
    .refine(
      (items) => {
        const orders = items.map((i) => i.order);
        return new Set(orders).size === orders.length;
      },
      { message: 'Порядок ингредиентов должен быть уникальным' },
    ),
  steps: z
    .array(RecipeStepInputSchema)
    .min(1, {
      message: 'Рецепт должен содержать хотя бы один шаг приготовления',
    })
    .max(50, { message: 'Максимум 50 шагов' })
    .refine(
      (items) => {
        const numbers = items.map((s) => s.stepNumber);
        return new Set(numbers).size === numbers.length;
      },
      { message: 'Номера шагов должны быть уникальными' },
    ),
  categoryIds: z
    .array(z.uuid({ message: 'ID категории должен быть корректным UUID' }))
    .max(10, { message: 'Максимум 10 категорий' })
    .refine((ids) => new Set(ids).size === ids.length, {
      message: 'ID категорий не должны повторяться',
    }),
  tags: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .min(2, { message: 'Тег должен содержать минимум 2 символа' })
        .max(30, { message: 'Тег не должен превышать 30 символов' }),
    )
    .max(15, { message: 'Максимум 15 тегов' })
    .refine((tags) => new Set(tags).size === tags.length, {
      message: 'Теги не должны повторяться',
    }),
});

export const CreateRecipeSchema = RecipeFields.extend({
  servings: RecipeFields.shape.servings.default(1),
  difficulty: RecipeFields.shape.difficulty.default('MEDIUM'),
  isPublished: RecipeFields.shape.isPublished.default(false),
  categoryIds: RecipeFields.shape.categoryIds.default([]),
  tags: RecipeFields.shape.tags.default([]),
});

export class CreateRecipeDto extends createZodDto(CreateRecipeSchema) {}
