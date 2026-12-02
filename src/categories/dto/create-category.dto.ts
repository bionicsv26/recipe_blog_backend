import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import {
  hasAtLeastOneField,
  AT_LEAST_ONE_FIELD_MESSAGE,
} from '../../common/dto/patch.schema';

const CategoryFields = z.object({
  name: z
    .string()
    .trim()
    .min(2, { message: 'Название категории минимум 2 символа' })
    .max(50),
  description: z.string().trim().max(255).optional().nullable(),
  imageUrl: z
    .url({ message: 'Некорректный URL изображения' })
    .optional()
    .nullable(),
  order: z
    .number()
    .int()
    .min(0, { message: 'Порядок не может быть отрицательным' })
    .max(10000, { message: 'Максимальный порядок 10000' }),
});

export const CreateCategorySchema = CategoryFields.extend({
  order: CategoryFields.shape.order.default(0),
});

export const UpdateCategorySchema = CategoryFields.partial().refine(
  hasAtLeastOneField,
  { message: AT_LEAST_ONE_FIELD_MESSAGE },
);

export class CreateCategoryDto extends createZodDto(CreateCategorySchema) {}
export class UpdateCategoryDto extends createZodDto(UpdateCategorySchema) {}
