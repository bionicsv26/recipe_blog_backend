import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { PaginationMetaSchema } from '../../common/dto/pagination-response.dto';
import { UserRefSchema } from '../../common/dto/user-ref.dto';

export const ReviewImageSchema = z.object({
  id: z.uuid(),
  url: z.string(),
  order: z.number().int(),
  reviewId: z.uuid(),
  createdAt: z.string().meta({ format: 'date-time' }),
});

export const ReviewSchema = z.object({
  id: z.uuid(),
  rating: z.number().int().meta({ description: 'Оценка 1–5' }),
  comment: z.string().nullable(),
  userId: z.uuid(),
  recipeId: z.uuid(),
  createdAt: z.string().meta({ format: 'date-time' }),
  updatedAt: z.string().meta({ format: 'date-time' }),
  images: z.array(ReviewImageSchema),
  user: UserRefSchema,
});

export const ReviewListResponseSchema = z.object({
  items: z.array(ReviewSchema),
  meta: PaginationMetaSchema,
});

export class ReviewResponseDto extends createZodDto(ReviewSchema) {}
export class ReviewListResponseDto extends createZodDto(
  ReviewListResponseSchema,
) {}
