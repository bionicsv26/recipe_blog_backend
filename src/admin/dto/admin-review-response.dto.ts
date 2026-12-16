import { createZodDto } from 'nestjs-zod';
import { z } from 'zod';
import { ReviewSchema } from '../../reviews/dto/review-response.dto';
import { PaginationMetaSchema } from '../../common/dto/pagination-response.dto';

// Админ видит, к какому рецепту отзыв — добавляем ссылку на рецепт
export const AdminReviewSchema = ReviewSchema.extend({
  recipe: z.object({
    id: z.uuid(),
    title: z.string(),
    slug: z.string(),
  }),
});

export const AdminReviewListResponseSchema = z.object({
  items: z.array(AdminReviewSchema),
  meta: PaginationMetaSchema,
});

export class AdminReviewListResponseDto extends createZodDto(
  AdminReviewListResponseSchema,
) {}
